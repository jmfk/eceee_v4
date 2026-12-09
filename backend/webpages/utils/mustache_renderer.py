"""
Mustache template renderer for component styles, gallery styles, and carousel styles.
"""

import chevron
from django.template import TemplateDoesNotExist


def load_mustache_template(template_name):
    """
    Load a Mustache template file using Django's template finder.

    Args:
        template_name: Template path (e.g., "easy_widgets/widgets/navbar.mustache")

    Returns:
        str: Raw template string

    Raises:
        TemplateDoesNotExist: If template file is not found
    """
    import os

    try:
        # Use Django's template engine to find the template location
        # but don't parse it (since Mustache syntax conflicts with Django syntax)
        from django.template import engines

        # Get Django template engine
        django_engine = engines["django"]

        # Find the template file using Django's loader
        template_path = None
        for template_dir in django_engine.engine.dirs:
            full_path = os.path.join(template_dir, template_name)
            if os.path.exists(full_path):
                template_path = full_path
                break

        # Also check app directories
        if not template_path:
            for loader in django_engine.engine.template_loaders:
                try:
                    # Use get_template_sources to find the template
                    for origin in loader.get_template_sources(template_name):
                        if os.path.exists(origin.name):
                            template_path = origin.name
                            break
                    if template_path:
                        break
                except (AttributeError, ImportError):
                    continue

        if not template_path:
            raise TemplateDoesNotExist(f"Mustache template not found: {template_name}")

        # Read the raw template source without Django parsing
        with open(template_path, "r", encoding="utf-8") as f:
            return f.read()

    except TemplateDoesNotExist:
        raise
    except Exception as e:
        import logging

        logger = logging.getLogger(__name__)
        logger.error(f"Error loading Mustache template '{template_name}': {e}")
        raise


def render_mustache(template, context):
    """
    Render a Mustache template with the given context.

    Args:
        template: Mustache template string
        context: Dictionary of template variables

    Returns:
        Rendered HTML string
    """
    try:
        return chevron.render(template, context)
    except Exception as e:
        # Log error and return safe fallback
        import logging

        logger = logging.getLogger(__name__)
        logger.error(f"Mustache render error: {e}")
        return f"<!-- Template render error: {str(e)} -->"


def prepare_gallery_context(
    images, config, style_vars=None, imgproxy_config=None, lightbox_config=None, style_defaults=None
):
    """
    Prepare context for gallery template rendering.

    Args:
        images: List of image dicts (url, width, height, alt, caption, etc.)
        config: Widget configuration
        style_vars: Style-specific variables
        imgproxy_config: Imgproxy configuration from style (can be overridden by widget config)
        lightbox_config: Lightbox-specific imgproxy configuration from style
        style_defaults: Style default values (enableLightbox, defaultShowCaptions, etc.)

    Returns:
        Dictionary ready for Mustache rendering
    """
    from file_manager.imgproxy import imgproxy_service

    style_vars = {
        name: value.get("default") if isinstance(value, dict) and "default" in value else value
        for name, value in (style_vars or {}).items()
    }

    # Merge style imgproxy config with widget overrides
    final_imgproxy_config = {**(imgproxy_config or {})}
    if config.get("imgproxy_override"):
        final_imgproxy_config.update(config["imgproxy_override"])

    # Merge lightbox config (separate from thumbnail config)
    final_lightbox_config = {**(lightbox_config or {})}
    if config.get("lightbox_imgproxy_override"):
        final_lightbox_config.update(config["lightbox_imgproxy_override"])

    # Add index to each image and process with imgproxy (make a copy to avoid mutating input)
    indexed_images = []
    for i, img in enumerate(images):
        img_copy = img.copy() if isinstance(img, dict) else {}
        img_copy["index"] = i
        img_copy["title"] = img_copy.get("title") or ""
        img_copy["alt"] = (
            img_copy.get("alt") or img_copy.get("altText") or img_copy.get("alt_text") or img_copy.get("title") or ""
        )

        # Keep the original URL only as the imgproxy signing source. ImageWidget
        # supplies processed URLs that must remain the public-render fallback.
        original_url = img_copy.get("url")
        processed_url = img_copy.get("src_url") or img_copy.get("srcUrl")
        processed_lightbox_url = img_copy.get("lightbox_url") or img_copy.get("lightboxUrl") or processed_url
        img_copy["url"] = processed_url or ""
        img_copy["lightboxUrl"] = processed_lightbox_url

        # Generate responsive imgproxy URLs if config provided and image has URL
        if final_imgproxy_config and original_url:
            try:
                # Extract max dimensions (prefer max_width/max_height, fallback to width/height)
                max_width = final_imgproxy_config.get("max_width") or final_imgproxy_config.get("width")
                max_height = final_imgproxy_config.get("max_height") or final_imgproxy_config.get("height")

                # Get original dimensions from image
                original_width = img_copy.get("width")
                original_height = img_copy.get("height")

                # Generate responsive URLs
                responsive_data = imgproxy_service.generate_responsive_urls(
                    source_url=original_url,
                    max_width=max_width,
                    max_height=max_height,
                    original_width=original_width,
                    original_height=original_height,
                    resize_type=final_imgproxy_config.get("resize_type", "fit"),
                    gravity=final_imgproxy_config.get("gravity", "sm"),
                    quality=final_imgproxy_config.get("quality"),
                    format=final_imgproxy_config.get("format"),
                )

                # Update image with responsive data (all camelCase)
                responsive_urls = [
                    value.get("url")
                    for key, value in responsive_data.items()
                    if key.endswith("x") and isinstance(value, dict)
                ]
                processed_style_url = responsive_data.get("1x", {}).get("url")
                if processed_style_url and all(url and url != original_url for url in responsive_urls):
                    img_copy["url"] = processed_style_url  # Backward compat
                    img_copy["displayWidth"] = responsive_data["1x"]["width"]
                    img_copy["displayHeight"] = responsive_data["1x"]["height"]
                    img_copy["srcset"] = responsive_data.get("srcset", "")
                    img_copy["responsiveSizes"] = responsive_data.get("sizes", [])
            except Exception as e:
                # Log error but retain the already processed URL.
                import logging

                logger = logging.getLogger(__name__)
                logger.warning(f"Failed to generate imgproxy URL for gallery image: {e}")

        # Generate lightbox URL with separate sizing config
        if final_lightbox_config and original_url:
            try:
                # Extract lightbox max dimensions
                lb_max_width = (
                    final_lightbox_config.get("max_width")
                    or final_lightbox_config.get("maxWidth")
                    or final_lightbox_config.get("width")
                )
                lb_max_height = (
                    final_lightbox_config.get("max_height")
                    or final_lightbox_config.get("maxHeight")
                    or final_lightbox_config.get("height")
                )

                # Get original dimensions from image
                original_width = img_copy.get("width")
                original_height = img_copy.get("height")

                # Generate lightbox URL
                lightbox_data = imgproxy_service.generate_responsive_urls(
                    source_url=original_url,
                    max_width=lb_max_width,
                    max_height=lb_max_height,
                    original_width=original_width,
                    original_height=original_height,
                    resize_type=final_lightbox_config.get("resize_type", "fit"),
                    gravity=final_lightbox_config.get("gravity", "sm"),
                    quality=final_lightbox_config.get("quality"),
                    format=final_lightbox_config.get("format"),
                )

                # Set lightbox URL (camelCase)
                processed_lightbox_url = lightbox_data.get("1x", {}).get("url")
                if processed_lightbox_url and processed_lightbox_url != original_url:
                    img_copy["lightboxUrl"] = processed_lightbox_url
            except Exception as e:
                # Log error but retain the already processed lightbox URL.
                import logging

                logger = logging.getLogger(__name__)
                logger.warning(f"Failed to generate lightbox imgproxy URL: {e}")

        indexed_images.append(img_copy)

    # Extract lightbox button config from lightbox_config or style_vars
    lightbox_button_class = ""
    lightbox_close_icon = ""
    lightbox_prev_icon = ""
    lightbox_next_icon = ""
    lightbox_template = ""

    if final_lightbox_config:
        lightbox_button_class = final_lightbox_config.get("button_class") or final_lightbox_config.get(
            "buttonClass", ""
        )
        lightbox_close_icon = final_lightbox_config.get("close_icon") or final_lightbox_config.get("closeIcon", "")
        lightbox_prev_icon = final_lightbox_config.get("prev_icon") or final_lightbox_config.get("prevIcon", "")
        lightbox_next_icon = final_lightbox_config.get("next_icon") or final_lightbox_config.get("nextIcon", "")

    # Apply style defaults with widget overrides
    style_defaults = style_defaults or {}

    # Widget config overrides take precedence, then style defaults, then hardcoded defaults
    show_captions = config.get("show_captions")
    if show_captions is None:
        show_captions = style_defaults.get("defaultShowCaptions", True)

    enable_lightbox = style_defaults.get("enableLightbox", True)

    lightbox_group = config.get("lightbox_group")
    if lightbox_group is None:
        lightbox_group = style_defaults.get("defaultLightboxGroup", "")

    randomize = config.get("randomize")
    if randomize is None:
        randomize = style_defaults.get("defaultRandomize", False)

    # Get lightbox template from style
    if style_defaults.get("lightboxTemplate"):
        lightbox_template = style_defaults["lightboxTemplate"]

    return {
        "images": indexed_images,
        "imageCount": len(images),
        "multipleImages": len(images) > 1,
        "showCaptions": show_captions,
        "enableLightbox": enable_lightbox,
        "lightboxGroup": lightbox_group,
        "randomize": randomize,
        "lightboxTemplate": lightbox_template,
        "lightboxButtonClass": lightbox_button_class,
        "lightboxCloseIcon": lightbox_close_icon,
        "lightboxPrevIcon": lightbox_prev_icon,
        "lightboxNextIcon": lightbox_next_icon,
        "columns": style_vars.get("columns", 3) if style_vars else 3,
        **(style_vars or {}),
        "title": config["title"] if config.get("title") is not None else (style_vars or {}).get("title", ""),
    }


def prepare_carousel_context(images, config, style_vars=None, imgproxy_config=None, style_defaults=None):
    """
    Prepare context for carousel template rendering.

    Args:
        images: List of image dicts (url, width, height, alt, caption, etc.)
        config: Widget configuration
        style_vars: Style-specific variables
        imgproxy_config: Imgproxy configuration from style (can be overridden by widget config)
        style_defaults: Style default values (defaultShowCaptions, defaultAutoPlay, etc.)

    Returns:
        Dictionary ready for Mustache rendering
    """
    from file_manager.imgproxy import imgproxy_service

    style_vars = {
        name: value.get("default") if isinstance(value, dict) and "default" in value else value
        for name, value in (style_vars or {}).items()
    }

    # Merge style imgproxy config with widget overrides
    final_imgproxy_config = {**(imgproxy_config or {})}
    if config.get("imgproxy_override"):
        final_imgproxy_config.update(config["imgproxy_override"])

    # Add index to each image and process with imgproxy (make a copy to avoid mutating input)
    indexed_images = []
    for i, img in enumerate(images):
        img_copy = img.copy() if isinstance(img, dict) else {}
        img_copy["index"] = i
        img_copy["title"] = img_copy.get("title") or ""
        img_copy["alt"] = (
            img_copy.get("alt") or img_copy.get("altText") or img_copy.get("alt_text") or img_copy.get("title") or ""
        )

        # ImageWidget has already generated the public URL. Keep the original
        # only as the source for an optional style-specific transformation.
        original_url = img_copy.get("url")
        processed_url = img_copy.get("src_url") or img_copy.get("srcUrl")
        img_copy["url"] = processed_url or ""

        # Generate responsive imgproxy URLs if config provided and image has URL
        if final_imgproxy_config and original_url:
            try:
                # Extract max dimensions (prefer max_width/max_height, fallback to width/height)
                max_width = final_imgproxy_config.get("max_width") or final_imgproxy_config.get("width")
                max_height = final_imgproxy_config.get("max_height") or final_imgproxy_config.get("height")

                # Get original dimensions from image
                original_width = img_copy.get("width")
                original_height = img_copy.get("height")

                # Generate responsive URLs
                responsive_data = imgproxy_service.generate_responsive_urls(
                    source_url=original_url,
                    max_width=max_width,
                    max_height=max_height,
                    original_width=original_width,
                    original_height=original_height,
                    resize_type=final_imgproxy_config.get("resize_type", "fit"),
                    gravity=final_imgproxy_config.get("gravity", "sm"),
                    quality=final_imgproxy_config.get("quality"),
                    format=final_imgproxy_config.get("format"),
                )

                # Update image with responsive data (all camelCase)
                responsive_urls = [
                    value.get("url")
                    for key, value in responsive_data.items()
                    if key.endswith("x") and isinstance(value, dict)
                ]
                processed_style_url = responsive_data.get("1x", {}).get("url")
                if processed_style_url and all(url and url != original_url for url in responsive_urls):
                    img_copy["url"] = processed_style_url  # Backward compat
                    img_copy["displayWidth"] = responsive_data["1x"]["width"]
                    img_copy["displayHeight"] = responsive_data["1x"]["height"]
                    img_copy["srcset"] = responsive_data.get("srcset", "")
                    img_copy["responsiveSizes"] = responsive_data.get("sizes", [])
            except Exception as e:
                # Log error but retain the already processed URL.
                import logging

                logger = logging.getLogger(__name__)
                logger.warning(f"Failed to generate imgproxy URL for carousel image: {e}")

        indexed_images.append(img_copy)

    # Apply style defaults with widget overrides
    style_defaults = style_defaults or {}

    # Widget config overrides take precedence, then style defaults, then hardcoded defaults
    show_captions = config.get("show_captions")
    if show_captions is None:
        show_captions = style_defaults.get("defaultShowCaptions", True)

    auto_play = config.get("auto_play")
    if auto_play is None:
        auto_play = style_defaults.get("defaultAutoPlay", False)

    auto_play_interval = config.get("auto_play_interval")
    if auto_play_interval is None:
        auto_play_interval = style_defaults.get("defaultAutoPlayInterval", 3)

    randomize = config.get("randomize")
    if randomize is None:
        randomize = style_defaults.get("defaultRandomize", False)

    return {
        "images": indexed_images,
        "imageCount": len(images),
        "multipleImages": len(images) > 1,
        "showCaptions": show_captions,
        "autoPlay": auto_play,
        "autoPlayInterval": auto_play_interval,
        "randomize": randomize,
        **(style_vars or {}),
        "title": config["title"] if config.get("title") is not None else (style_vars or {}).get("title", ""),
    }


def prepare_component_context(content, anchor="", style_vars=None, config=None, slots=None):
    """
    Prepare context for component style template rendering.

    Args:
        content: The content to render (HTML string or dict)
        anchor: Optional anchor/heading text
        style_vars: Style-specific variables
        config: Raw widget configuration (snake_case) - NEW
        slots: Slot data for container widgets - NEW

    Returns:
        Dictionary ready for Mustache rendering
    """
    return {
        "content": content,
        "anchor": anchor,
        "config": config or {},  # NEW: Widget configuration (snake_case)
        "slots": slots or {},  # NEW: Slot data for container widgets
        **(style_vars or {}),
    }
