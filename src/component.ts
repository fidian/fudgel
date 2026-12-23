/**
 * Set up config and define a custom element.
 */
import { newSet } from './sets.js';
import { events } from './events.js';
import { Emitter } from './emitter.js';
import { allControllers } from './all-controllers.js';
import { lifecycle } from './lifecycle.js';
import { ComponentInfo, allComponents } from './all-components.js';
import {
    camelToDash,
    dashToCamel,
    getAttribute,
    hasOwn,
    setAttribute,
    isTemplate,
    isString,
} from './util.js';
import {
    Controller,
    ControllerConstructor,
    ControllerMetadata,
} from './controller-types.js';
import {
    constructSheet,
    createElement,
    createTemplate,
    createTreeWalker,
    sandboxStyleRules,
    toggleClass,
} from './elements.js';
import {
    CustomElementConfig,
    CustomElementConfigInternal,
} from './custom-element-config.js';
import { metadata } from './symbols.js';
import { linkNodes } from './link-unlink.js';
import { patchSetter, removeSetters } from './setter.js';
import { whenParsed } from './when-parsed.js';
import { change } from './change.js';

// Decorator to wire a class as a custom component
export const Component =
    (tag: string, config: CustomElementConfig) =>
    (target: ControllerConstructor) => {
        component(tag, config, target);
        // Returns void
    }

export const component = (
    tag: string,
    configInitial: CustomElementConfig,
    constructor?: ControllerConstructor
): CustomElementConstructor => {
    const cssClassName = `fudgel_${tag}`;
    const style = scopeStyle(
        configInitial.style || '',
        tag,
        cssClassName,
        configInitial.useShadow
    );
    constructor = constructor || class implements Controller {};
    const template = createTemplate(configInitial.template);
    const updateClasses = (templateNode: HTMLTemplateElement) => {
        const treeWalker = createTreeWalker(templateNode.content, 0x01);
        let currentNode;

        while ((currentNode = treeWalker.nextNode() as HTMLElement)) {
            if (isTemplate(currentNode)) {
                updateClasses(currentNode as HTMLTemplateElement);
            }

            // Append to the text rather than use classList, which would
            // drop repeated tokens and collapse whitespace inside any
            // {{ }} expressions the attribute holds.
            const classes = getAttribute(currentNode, 'class');
            setAttribute(
                currentNode,
                'class',
                classes ? classes + ' ' + cssClassName : cssClassName
            );
        }
    };
    updateClasses(template);
    // Property names, whichever way they were written.
    const names = (list?: Iterable<string>) =>
        newSet([...(list || [])].map(dashToCamel));
    const config = {
        ...configInitial,
        attr: names(configInitial.attr),
        cssClassName,
        prop: names(configInitial.prop),
        style,
        tag,
        template: template.innerHTML,
    } as CustomElementConfigInternal;

    let adopted: CSSStyleSheet | undefined;

    class CustomElement extends HTMLElement {
        [metadata]?: Controller;

        attributeChangedCallback(
            attributeName: string,
            _oldValue: string,
            newValue: string
        ) {
            change(this[metadata], dashToCamel(attributeName), newValue);
        }

        connectedCallback() {
            // The root is the element where our template content will be placed.
            const root = config.useShadow
                ? this.shadowRoot || this.attachShadow({ mode: 'open' })
                : this;

            // Create the controller and set up links between element and controller
            const controllerMetadata: ControllerMetadata = {
                ...config,
                events: new Emitter<string>(),
                host: this,
                root,
                tagName: tag,
            };
            const controller = new constructor!(controllerMetadata);
            this[metadata] = controller;
            controller[metadata] = controllerMetadata;
            allControllers.add(controller);

            // Set the class on the host element. Child elements will have
            // it set through the preprocessed template string.
            toggleClass(this, cssClassName, true);

            // Set up bindings before adding child nodes
            for (const propertyName of config.attr) {
                const attributeName = camelToDash(propertyName);

                // Set the initial value. An absent attribute leaves the
                // controller's own default alone; later changes, including
                // a removal (which sets null), arrive at
                // attributeChangedCallback.
                const initial = getAttribute(this, attributeName);

                if (initial !== null) {
                    change(controller, propertyName, initial);
                }

                // When the internal property changes, update the attribute:
                // a string is set, true becomes an empty string, and false,
                // null and undefined remove it.
                patchSetter(controller, propertyName, (newValue: any) => {
                    if (
                        (isString(newValue) ||
                            newValue == null ||
                            newValue === !!newValue) &&
                        controller[metadata]
                    ) {
                        setAttribute(this, attributeName, newValue);
                    }
                });
            }

            for (const propertyName of config.prop) {
                if (hasOwn(this, propertyName)) {
                    change(
                        controller,
                        propertyName,
                        (this as any)[propertyName]
                    );
                }

                // When element changes, update controller
                patchSetter(this, propertyName, (newValue: any) =>
                    change(controller, propertyName, newValue)
                );

                // When controller changes, update element
                patchSetter(
                    controller,
                    propertyName,
                    (newValue: any) => ((this as any)[propertyName] = newValue)
                );

                // Assign the property back to the element in case it was
                // listed as both a property and an attribute.
                (this as any)[propertyName] = controller[propertyName];
            }

            // Initialize before adding child nodes
            lifecycle(controller, 'init');

            whenParsed(this, root, () => {
                // Verify that the controller is still bound to an element. Avoids
                // a race condition where an element is added but not "parsed"
                // immediately, then removed before this callback can fire.
                if (controller[metadata]) {
                    lifecycle(controller, 'parse');

                    // Create initial child elements from the template. This creates them
                    // and adds them to the DOM, so do not use `link()`.
                    const template = createTemplate(config.template);
                    linkNodes(controller, template.content);

                    // Remove all existing content when not using a shadow DOM to simulate
                    // the same behavior shown when using a shadow DOM.
                    root.innerHTML = '';

                    // With a shadow DOM, append styling within the element.
                    // Add styling to either the parent document or the parent shadow root.
                    const styleParent = root.getRootNode() as
                        | Document
                        | ShadowRoot;

                    if (
                        config.style &&
                        !styleParent.querySelector('style.' + cssClassName)
                    ) {
                        const s = createElement('style');
                        toggleClass(s, cssClassName, true);
                        s.prepend(config.style);
                        ((styleParent as any).body || styleParent).prepend(s);

                        // A Content-Security-Policy without inline styles
                        // leaves the element without a sheet. A constructed
                        // one is allowed.
                        if (!s.sheet) {
                            adopted = adopted || constructSheet(config.style);
                            styleParent.adoptedStyleSheets = [
                                ...newSet([
                                    ...styleParent.adoptedStyleSheets,
                                    adopted,
                                ]),
                            ];
                        }
                    }

                    // Finally, add the processed nodes
                    root.append(template.content);
                    lifecycle(controller, 'viewInit');
                }
            });
        }

        disconnectedCallback() {
            const controller = this[metadata];

            // Absent when the controller's constructor threw.
            if (controller) {
                lifecycle(controller, 'destroy');

                // Remove the controller from the global list
                allControllers.delete(controller);

                // Remove setters on the element and the controller. Something
                // may still hold the controller, such as a pending request,
                // and it must not write to an element that was moved and has
                // a new controller by now.
                removeSetters(this);
                removeSetters(controller);

                // Remove the controller's metadata
                delete controller[metadata];

                // Remove the link to the controller
                delete this[metadata];
            }
        }
    }
    // iOS 15 Safari doesn't support static initialization blocks.
    // Using this line inside the class
    //     static observedAttributes = [...config.attr].map(camelToDash);
    // Produces this line after transpilation
    //     static { this.observedAttributes = [...config.attr].map(camelToDash); }
    // And that produces the errors (only one of the following)
    //     SyntaxError: Unexpected token '{'
    //     Unhandled Promise Rejection: SyntaxError: Unexpected token '{'
    // This can change once CanIUse shows better support for static
    // initialization blocks. Currently (Feb 2026) it blocks 0.88% of global
    // users.  https://caniuse.com/mdn-javascript_classes_static_initialization_blocks
    (CustomElement as any).observedAttributes = [...config.attr].map(camelToDash);

    const componentInfo: ComponentInfo = [
        CustomElement,
        constructor!,
        config,
    ];
    events.emit('component', ...componentInfo);

    // A name that is already defined is skipped, so the same library can be
    // loaded twice. Anything else define() rejects, such as a name without
    // a hyphen, throws here rather than leaving an element that silently
    // never upgrades.
    if (!customElements.get(tag)) {
        customElements.define(tag, CustomElement);
        allComponents.add(componentInfo);
    }

    return CustomElement;
};

const scopeStyleRule = (
    rule: CSSStyleRule,
    tagForScope: string,
    className: string,
    useShadow?: boolean
) => {
    // Only a style rule has a selector.
    const original: string | undefined = rule.selectorText;

    if (original) {
        // Split on the commas between selectors, not the ones inside :is(),
        // :not() or an attribute value, then scope each selector.
        const scoped = original
            .match(/(?:\([^)]*\)|\[[^\]]*\]|[^,])+/g)!
            .map(selector => {
                // A pseudo-element must stay last, so the scoping class goes
                // before it. (The browser has already serialized the legacy
                // :before as ::before.)
                const [, base, pseudo = ''] = selector
                    .trim()
                    .match(/^(.*?)(::[\w-]+(?:\([^)]*\))?)?$/)!;
                // :host, :host(X) or :host-context(X), and whatever follows
                const [, context, arg = '', rest] =
                    base.match(/^:host(-context)?(?:\(([^)]*)\))?(.*)$/) || [];
                const addSuffix = (x: string) => `${x}.${className}${pseudo}`;

                if (rest == undefined) {
                    // No host form: the element and its own descendants.
                    return useShadow
                        ? addSuffix(base)
                        : `${tagForScope} ${addSuffix(base)}`;
                }

                if (useShadow) {
                    // The shadow root scopes the host itself; a descendant
                    // still needs the class so a nested light DOM component
                    // is not styled too.
                    return rest.trim() ? addSuffix(base) : base + pseudo;
                }

                // A descendant of the host gets the class too, as in the
                // shadow DOM, so a nested component is not styled by accident.
                return (
                    (context ? `${arg} ${tagForScope}` : tagForScope + arg) +
                    (rest.trim() ? addSuffix(rest) : pseudo)
                );
            })
            .join(',');
        rule.selectorText = scoped;

        // The browser ignores a selector it cannot parse, which would leave
        // the rule exactly as written and applying to the whole page.
        if (scoped != original && rule.selectorText == original) {
            console.error(`Unable to scope selector: ${scoped}`);
        }

        tagForScope = ''; // Don't need to scope children selectors
    }

    for (const childRule of rule.cssRules || []) {
        scopeStyleRule(childRule as CSSStyleRule, tagForScope, className, useShadow);
    }

    return rule.cssText;
};

// Exported for easier testing
export const scopeStyle = (
    style: string,
    tag: string,
    className: string,
    useShadow?: boolean
) =>
    [...sandboxStyleRules(style)]
        .map(rule => scopeStyleRule(rule as CSSStyleRule, tag, className, useShadow))
        .join('');
