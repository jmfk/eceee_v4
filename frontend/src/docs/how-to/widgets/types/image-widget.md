---
id: widget-image-widget
title: Image widget
summary: Display a single image, gallery, carousel, or video-style media item.
order: 109
sectionId: widgets
sectionTitle: Widgets
sectionSummary: Add, edit, move, copy, hide, and remove widgets in page and object editors.
sectionOrder: 2
---

# Image widget

Display a single image, gallery, carousel, or video-style media item.

<!-- narration: Use the Image widget when media is the primary content in a slot. -->
<!-- goal: In this walkthrough, we add the Image widget to a page slot and open its settings. -->
<!-- why: This matters because each widget type has its own purpose, and choosing the right widget keeps the page easier to maintain. -->
<!-- outcome: After this walkthrough, you should know where to add the Image widget and where to continue configuring it. -->

1. Add or edit an Image widget.
2. Select the image or media collection.
3. Choose the display mode, such as single image, gallery, or carousel.
4. Configure captions, lightbox, random order, and auto-advance only when needed.
5. Preview the result to confirm image sizing and cropping.

For gallery image styles with a heading, edit **Title** in the widget settings. The title belongs to this widget, so the same style can be reused with different headings.

The image style's Mustache template must use the widget title instead of fixed text:

```html
{{#title}}<h4 class="partner-images-heading">{{title}}</h4>{{/title}}
```

Outside `{{#images}}`, `{{title}}` is the widget heading. Inside that section it remains each image's title. A style can supply a fallback through `variables.title`; a widget title overrides it, and an explicitly empty title hides the heading when using the conditional above. Use ordinary double braces to escape title text.

```video
[
  { "type": "goto", "path": "/pages/101/edit/slots", "caption": "Start in All Slots on a page editor so you can add the Image widget in context." },
  { "type": "click", "selector": "[data-testid='page-slot-toggle-content']", "caption": "Expand the Main Content slot so its widget controls are visible." },
  { "type": "click", "selector": "[data-testid='page-slot-add-content']", "caption": "Click the plus icon on the Main Content slot." },
  { "type": "click", "selector": "[data-testid='page-widget-option-easy-widgets-imagewidget']", "caption": "Choose Image widget from the widget picker." },
  { "type": "click", "selector": "[data-testid='page-widget-edit-easy-widgets-imagewidget']", "caption": "Open the settings panel for the new Image widget." },
  { "type": "caption", "caption": "Configure the fields, then save and preview the page before publishing.", "ms": 1200 }
]
```
