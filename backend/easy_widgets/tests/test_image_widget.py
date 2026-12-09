from types import SimpleNamespace
from unittest.mock import patch

from django.template.loader import render_to_string
from django.test import SimpleTestCase

from easy_widgets.widgets.image import ImageConfig, ImageWidget
from webpages.utils.mustache_renderer import prepare_carousel_context, prepare_gallery_context


class ImageWidgetTests(SimpleTestCase):
    def test_title_is_optional_and_visible_in_the_editor(self):
        field = ImageConfig.model_json_schema()["properties"]["title"]

        self.assertTrue(field["editorPrimary"])
        self.assertEqual(field["component"], "TextInput")
        self.assertIsNone(ImageConfig().title)
        self.assertEqual(ImageConfig(title="Our 2027 Partners").title, "Our 2027 Partners")
        self.assertEqual(ImageConfig(title="").title, "")

    def test_image_style_title_uses_widget_override_and_keeps_image_titles(self):
        for prepare_context in (prepare_gallery_context, prepare_carousel_context):
            for config, expected in (
                ({}, "Style heading"),
                ({"title": None}, "Style heading"),
                ({"title": "Our 2027 Partners"}, "Our 2027 Partners"),
                ({"title": ""}, ""),
            ):
                with self.subTest(renderer=prepare_context.__name__, config=config):
                    result = prepare_context([{"title": "Image title"}], config, {"title": "Style heading"})
                    self.assertEqual(result["title"], expected)
                    self.assertEqual(result["images"][0]["title"], "Image title")

            self.assertEqual(prepare_context([{}], {"title": "Our Partners"})["images"][0]["title"], "")

    def test_image_style_variables_resolve_definition_defaults(self):
        for prepare_context in (prepare_gallery_context, prepare_carousel_context):
            with self.subTest(renderer=prepare_context.__name__):
                result = prepare_context([], {}, {"title": {"type": "string", "default": "Our Partners"}})
                self.assertEqual(result["title"], "Our Partners")

    def test_image_style_is_a_primary_editor_field(self):
        schema = ImageConfig.model_json_schema()

        self.assertTrue(schema["properties"]["imageStyle"]["editorPrimary"])

    @patch("file_manager.models.MediaCollection.objects.get")
    def test_collection_uses_stable_media_url(self, get_collection):
        media = SimpleNamespace(
            id="media-1",
            file_type="image",
            file_url="data:image/svg+xml,public",
            title="Public image",
            description="Caption",
            width=800,
            height=450,
            metadata={},
            get_uuid_url=lambda: "/api/v1/media/file/media-1/",
            get_file_url=lambda: "https://storage.invalid/derived.svg",
            get_imgproxy_url=lambda **kwargs: "https://imgproxy.invalid/thumb.webp",
        )
        files = get_collection.return_value.mediafile_set.filter.return_value
        files.order_by.return_value = [media]

        result = ImageWidget().resolve_collection_images("collection-1")

        self.assertEqual(result[0]["url"], "/api/v1/media/file/media-1/")

    @patch("file_manager.imgproxy.imgproxy_service.generate_responsive_urls")
    def test_default_image_uses_one_x_source_and_two_density_srcset(self, generate_responsive_urls):
        generate_responsive_urls.return_value = {
            "1x": {"url": "/image-1x.webp", "width": 600, "height": 338},
            "2x": {"url": "/image-2x.webp", "width": 1200, "height": 675},
            "srcset": "/image-1x.webp 600w, /image-2x.webp 1200w",
        }

        config = ImageWidget().prepare_template_context(
            {
                "image": {
                    "id": "media-1",
                    "url": "/original.jpg",
                    "type": "image",
                    "title": "Responsive image",
                    "width": 1600,
                    "height": 900,
                }
            }
        )
        html = render_to_string(
            "easy_widgets/widgets/image.html",
            {
                "config": config,
                "widget": SimpleNamespace(id="image-1"),
                "widget_type": SimpleNamespace(css_class_name="imagewidget"),
            },
        )

        self.assertIn('src="/image-1x.webp"', html)
        self.assertIn('srcset="/image-1x.webp 600w, /image-2x.webp 1200w"', html)
        self.assertIn('width="600"', html)
        self.assertIn('height="338"', html)
        self.assertIn('data-lightbox-src="/image-1x.webp"', html)
        self.assertNotIn('src="/original.jpg"', html)
        generate_responsive_urls.assert_called_once_with(
            source_url="/original.jpg",
            max_width=896,
            max_height=None,
            original_width=1600,
            original_height=900,
            resize_type="fit",
            gravity="sm",
            quality=85,
            format="webp",
        )

    @patch("file_manager.imgproxy.imgproxy_service.generate_url")
    @patch("file_manager.imgproxy.imgproxy_service.generate_responsive_urls")
    def test_legacy_image_url_is_signed_when_dimensions_are_unavailable(self, generate_responsive_urls, generate_url):
        generate_responsive_urls.return_value = {"srcset": "", "sizes": []}
        generate_url.return_value = "/legacy-896.webp"

        config = ImageWidget().prepare_template_context(
            {
                "image_url": "/legacy-original.jpg",
                "alt_text": "Legacy image",
            }
        )
        html = render_to_string(
            "easy_widgets/widgets/image.html",
            {
                "config": config,
                "widget": SimpleNamespace(id="image-1"),
                "widget_type": SimpleNamespace(css_class_name="imagewidget"),
            },
        )

        self.assertIn('src="/legacy-896.webp"', html)
        self.assertIn('data-lightbox-src="/legacy-896.webp"', html)
        self.assertNotIn('src="/legacy-original.jpg"', html)
        generate_url.assert_called_once_with(
            source_url="/legacy-original.jpg",
            width=896,
            height=None,
            resize_type="fit",
            gravity="sm",
            quality=85,
            format="webp",
        )

    @patch("file_manager.imgproxy.imgproxy_service.generate_url", side_effect=ValueError("signing failed"))
    @patch("file_manager.imgproxy.imgproxy_service.generate_responsive_urls", side_effect=ValueError("signing failed"))
    def test_signing_failure_does_not_render_the_source_url(self, _generate_responsive_urls, _generate_url):
        config = ImageWidget().prepare_template_context(
            {
                "image": {
                    "id": "media-1",
                    "url": "/original.jpg",
                    "type": "image",
                    "title": "Unavailable image",
                }
            }
        )
        html = render_to_string(
            "easy_widgets/widgets/image.html",
            {
                "config": config,
                "widget": SimpleNamespace(id="image-1"),
                "widget_type": SimpleNamespace(css_class_name="imagewidget"),
            },
        )

        self.assertNotIn("/original.jpg", html)
        self.assertNotIn("<img", html)

    @patch("file_manager.imgproxy.imgproxy_service.generate_url", return_value="/original.jpg")
    @patch("file_manager.imgproxy.imgproxy_service.generate_responsive_urls")
    def test_source_url_returned_by_imgproxy_does_not_render(self, generate_responsive_urls, _generate_url):
        generate_responsive_urls.return_value = {
            "1x": {"url": "/original.jpg", "width": 896, "height": 504},
            "2x": {"url": "/original.jpg", "width": 1792, "height": 1008},
            "srcset": "/original.jpg 896w, /original.jpg 1792w",
        }
        config = ImageWidget().prepare_template_context(
            {
                "image": {
                    "id": "media-1",
                    "url": "/original.jpg",
                    "type": "image",
                    "title": "Unavailable image",
                }
            }
        )
        html = render_to_string(
            "easy_widgets/widgets/image.html",
            {
                "config": config,
                "widget": SimpleNamespace(id="image-1"),
                "widget_type": SimpleNamespace(css_class_name="imagewidget"),
            },
        )

        self.assertNotIn("/original.jpg", html)
        self.assertNotIn("<img", html)

    @patch("file_manager.imgproxy.imgproxy_service.generate_responsive_urls")
    def test_canonical_single_image_accepts_media_api_snake_case_urls(self, generate_responsive_urls):
        generate_responsive_urls.return_value = {
            "1x": {"url": "/image-896.webp", "width": 896, "height": 896},
            "srcset": "/image-896.webp 896w",
        }

        config = ImageWidget().prepare_template_context(
            {
                "image": {
                    "id": "media-1",
                    "imgproxy_base_url": "/full-size.jpg",
                    "thumbnail_url": "/thumbnail.jpg",
                    "type": "image",
                    "title": "The power of light",
                },
                "display_type": "gallery",
            }
        )

        self.assertEqual(config["media_items"][0]["url"], "/full-size.jpg")
        self.assertEqual(config["media_items"][0]["src_url"], "/image-896.webp")
        self.assertEqual(config["media_items"][0]["thumbnail_url"], "/thumbnail.jpg")
        self.assertEqual(config["display_type"], "single")
        generate_responsive_urls.assert_called_once_with(
            source_url="/full-size.jpg",
            max_width=896,
            max_height=None,
            original_width=None,
            original_height=None,
            resize_type="fit",
            gravity="sm",
            quality=85,
            format="webp",
        )

    @patch("file_manager.imgproxy.imgproxy_service.generate_responsive_urls")
    def test_widget_imgproxy_aliases_override_style_aliases(self, generate_responsive_urls):
        generate_responsive_urls.return_value = {}
        theme = SimpleNamespace(
            image_styles={
                "cropped": {
                    "imgproxy_config": {
                        "max_width": 800,
                        "max_height": 600,
                        "resize_type": "fit",
                    }
                }
            },
            gallery_styles={},
            carousel_styles={},
        )

        ImageWidget().prepare_template_context(
            {
                "image_style": "cropped",
                "image": {"id": "media-1", "url": "/original.jpg", "type": "image"},
                "imgproxyOverride": {"width": 400, "resizeType": "fill"},
            },
            {"theme": theme},
        )

        generate_responsive_urls.assert_called_once_with(
            source_url="/original.jpg",
            max_width=400,
            max_height=600,
            original_width=None,
            original_height=None,
            resize_type="fill",
            gravity="sm",
            quality=85,
            format="webp",
        )

    def test_styled_carousel_script_scopes_controls_and_supports_autoplay(self):
        script = ImageWidget._carousel_behavior_script({"autoPlay": True, "autoPlayInterval": 4})

        self.assertIn("script.previousElementSibling", script)
        self.assertIn("[data-direction]", script)
        self.assertIn("dataset.slideIndex", script)
        self.assertIn("window.setInterval", script)
        self.assertIn("}, 4000);", script)

    def test_carousel_context_normalizes_image_alt_text(self):
        context = prepare_carousel_context(
            [{"url": "data:image/svg+xml,image", "alt_text": "Slide one"}],
            {},
        )

        self.assertEqual(context["images"][0]["alt"], "Slide one")

    def test_gallery_context_keeps_processed_image_urls(self):
        context = prepare_gallery_context(
            [
                {
                    "url": "/original.jpg",
                    "src_url": "/processed.webp",
                    "lightbox_url": "/processed-lightbox.webp",
                }
            ],
            {},
        )

        self.assertEqual(context["images"][0]["url"], "/processed.webp")
        self.assertEqual(context["images"][0]["lightboxUrl"], "/processed-lightbox.webp")

        unavailable = prepare_gallery_context([{"url": "/original.jpg"}], {})
        self.assertEqual(unavailable["images"][0]["url"], "")
        self.assertIsNone(unavailable["images"][0]["lightboxUrl"])

    def test_carousel_context_keeps_processed_image_url(self):
        context = prepare_carousel_context(
            [{"url": "/original.jpg", "src_url": "/processed.webp"}],
            {},
        )

        self.assertEqual(context["images"][0]["url"], "/processed.webp")

        unavailable = prepare_carousel_context([{"url": "/original.jpg"}], {})
        self.assertEqual(unavailable["images"][0]["url"], "")

    @patch("file_manager.imgproxy.imgproxy_service.generate_responsive_urls")
    def test_styled_contexts_ignore_source_url_returned_by_imgproxy(self, generate_responsive_urls):
        generate_responsive_urls.return_value = {
            "1x": {"url": "/original.jpg", "width": 800, "height": 600},
            "2x": {"url": "/original.jpg", "width": 1600, "height": 1200},
            "srcset": "/original.jpg 800w, /original.jpg 1600w",
        }
        image = {
            "url": "/original.jpg",
            "src_url": "/processed.webp",
            "lightbox_url": "/processed-lightbox.webp",
        }

        gallery = prepare_gallery_context(
            [image],
            {},
            imgproxy_config={"width": 800},
            lightbox_config={"width": 1200},
        )
        carousel = prepare_carousel_context([image], {}, imgproxy_config={"width": 800})

        self.assertEqual(gallery["images"][0]["url"], "/processed.webp")
        self.assertEqual(gallery["images"][0]["lightboxUrl"], "/processed-lightbox.webp")
        self.assertNotIn("/original.jpg", gallery["images"][0].get("srcset", ""))
        self.assertEqual(carousel["images"][0]["url"], "/processed.webp")
        self.assertNotIn("/original.jpg", carousel["images"][0].get("srcset", ""))
