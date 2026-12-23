---
title: Bindings (Fudgel.js)
---

# Bindings

Fudgel uses a simple and powerful binding syntax to connect your component's template to its controller. Bindings are enclosed in double curly braces `{{openBrace}} {{closeBrace}}` and can be used to insert dynamic content into text and attribute values. Here's an example of a simple component that binds text and an attribute.

<code-sample sample="samples/binding-example.js"></code-sample>

The URL used in the link will be changed to match the `url` property from the controller, and the link text will reflect the `linkText` property. This will continue to update automatically as long as the component is in the DOM.

The bindings don't have to be simple property names. JavaScript syntax can perform calculations or call methods on the controller, such as a method that formats a date. A binding runs again when a top-level identifier in its expression is assigned, so pass a method the values it depends on: `{{openBrace}} format(date) {{closeBrace}}` updates when `date` is assigned, while `{{openBrace}} formatDate() {{closeBrace}}` runs once and never again. You are not allowed to use operators that change state, such as assignment (`=`), increment (`++`), or decrement (`--`). Learn more about [supported expressions](expressions.html) and [reactivity](reactivity.html).

Because not all JavaScript is supported in bindings and to encourage better separation of concerns, it's recommended to use methods to perform complex logic and update state. It also helps keep your templates clean and easy to read.

The link in the above example will be disabled for one of the items in the list. When an attribute is bound to a boolean expression, null, or undefined, the attribute will be added or removed based on the truthiness of the value. This is useful for attributes like `disabled`, `checked`, or `hidden`. However, if there is even one character outside of the binding in the attribute value, it will always be treated as a string.

Bindings are updated whenever a top-level property in the expression changes. For example, if you have a binding like `{{openBrace}} user.name {{closeBrace}}`, the binding will update whenever the `user` property is assigned a new object. However, changes to nested properties (like `user.name`) will not automatically trigger an update unless you reassign the `user` property itself or use the `update()` [utility function](utilities.html). The [Reactivity](reactivity.html) page covers exactly what is watched.

Similarly, bindings are used for other directives, such as [Event Directives](directive-event.html) and [If Directive](directive-if.html). This allows you to create dynamic behavior based on the component's state.

## Untrusted Data

A value bound in text or in an attribute is always inserted as plain text. Markup inside it is not parsed, it cannot end the attribute, and any braces in it are not evaluated. Some places give the value itself a meaning, and there Fudgel passes it on without checking it, as the browser would:

* `.inner-html`, `.outer-html` and `srcdoc` parse the value as HTML. Sanitize it first, or bind text instead.
* `href`, `src`, `action`, `formaction` and similar attributes and properties accept `javascript:` URLs. When someone else supplies the URL, check that it starts with `https:` or another scheme you expect.
* `onclick="{{openBrace}} value {{closeBrace}}"` and other `on...` attributes run the value as a script. Use the [`@` directive](directive-event.html).
* `style` attributes and the text of a `<style>` element are read as CSS.

Templates are code. An expression can call anything the page can reach, so never build a template out of data, such as `template: '<p>' + comment + '</p>'`. Bind the data instead.
