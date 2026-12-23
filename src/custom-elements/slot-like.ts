/* Slot-like component to enable slots in light DOM.
 *
 * Usage:
 *
 * <outer-element> <!-- a custom element; either shadow or light DOM -->
 *     <inner-element> <!-- another custom element; this one uses light DOM -->
 *         <div slot="title">
 *             <!-- named slot content -->
 *             Title
 *         </div>
 *         <!-- default slot content -->
 *         Other content
 *     </inner-element>
 * </outer-element>
 *
 * The inner element has a template similar to this and correctly uses these
 * slot-like components:
 *
 * <h1><slot-like name="title"></slot-like></h1>
 * <slot-like></slot-lik>
 *
 * The resulting DOM will be:
 *
 * <outer-element>
 *     <inner-element>
 *         <h1><slot-like name="title"><div slot="title">
 *             <!-- named slot content -->
 *             Title
 *         </div></slot-like></h1> <!-- named slot content -->
 *         <slot-like><div>
 *             <!-- default slot content -->
 *             Other content
 *         </div></slot-like>
 *     </inner-element>
 * </outer-element>
 */
import { allComponents } from '../all-components.js';
import { events } from '../events.js';
import {
    createElement,
    createDocumentFragment,
    createTemplate,
    createTreeWalker,
} from '../elements.js';
import { ControllerConstructor } from '../controller-types.js';
import { CustomElementConfigInternal } from '../custom-element-config.js';
import { Emitter } from '../emitter.js';
import { getAttribute, Obj, setAttribute } from '../util.js';
import { childScope, getScope, Scope } from '../scope.js';
import { metadata } from '../symbols.js';
import { newSet } from '../sets.js';
import { shorthandWeakMap } from '../maps.js';

export interface SlotInfo {
    e: Emitter; // Notifications of slot removals
    n: Record<string, DocumentFragment>; // Named content
    s: Scope; // Outer element's scope for Fudgel bindings
}

const metadataElementSlotContent = shorthandWeakMap<
    ShadowRoot | HTMLElement,
    SlotInfo
>();

const getFragment = (slotInfo: SlotInfo, name: string) =>
    slotInfo.n[name] || (slotInfo.n[name] = createDocumentFragment());

// Given an element, find its parent element. The parent element may be outside
// of a shadow root.
const getParent = (element: HTMLElement): HTMLElement | undefined =>
    element.parentElement ||
    (((element.getRootNode() as ShadowRoot) || {}).host as
        | HTMLElement
        | undefined);

const needsSlotPolyfill = /*@__PURE__*/ newSet<ControllerConstructor>();

export const defineSlotComponent = (name = 'slot-like') => {
    class SlotComponent extends HTMLElement {
        private _eventRemover?: VoidFunction;
        _slotInfo?: SlotInfo;
        private _fallback?: DocumentFragment; // Default content while hidden
        private _source?: DocumentFragment; // Where the children belong

        constructor() {
            super();

            // Find the parent custom element that is using this component.
            // The parent must not change even if this element is later relocated
            // elsewhere (eg. deeper via content projection into content
            // projection) in the DOM.
            let parent = getParent(this);

            while (
                parent &&
                !(this._slotInfo = metadataElementSlotContent(parent))
            ) {
                parent = getParent(parent);
            }
        }

        attributeChangedCallback(
            _name: string,
            oldValue: string,
            newValue: string
        ) {
            const slotInfo = this._slotInfo;

            // The initial attribute is reported before the element is
            // connected, which is when content is added.
            if (slotInfo && this._eventRemover && oldValue !== newValue) {
                this._removeContent(slotInfo, oldValue || '');
                this._addContent(slotInfo);
            }
        }

        connectedCallback() {
            const slotInfo = this._slotInfo;

            if (slotInfo) {
                // Set the scope of this element to be a child of the outer
                // element's scope.
                childScope(slotInfo.s, this);
                this._addContent(slotInfo);
            }
        }

        disconnectedCallback() {
            if (this._slotInfo) {
                this._removeContent(
                    this._slotInfo,
                    getAttribute(this, 'name') || ''
                );
            }
        }

        private _addContent(slotInfo: SlotInfo) {
            const name = getAttribute(this, 'name') || '';
            const content = getFragment(slotInfo, name);

            if (!this._fallback) {
                this._fallback = createDocumentFragment();
                this._fallback.append(...this.childNodes);
            }

            // Any node counts, even a comment. Structural directives leave
            // one in place of an element that may appear later.
            this.append(
                (this._source = content.firstChild ? content : this._fallback)
            );
            this._eventRemover = slotInfo.e.on(name, () => {
                this._removeContent(slotInfo, name);
                this._addContent(slotInfo);
            });
        }

        private _removeContent(slotInfo: SlotInfo, oldName: string) {
            this._eventRemover!();
            this._source!.append(...this.childNodes);
            slotInfo.e.emit(oldName);
        }
    }

    (SlotComponent as any).observedAttributes = ['name'];
    customElements.define(name, SlotComponent);

    events.on('init', controller => {
        if (needsSlotPolyfill.has(controller.constructor)) {
            const {
                root: controllerRoot,
                host: controllerHost,
                events: controllerEvents,
            } = controller[metadata]!;
            controllerEvents.on('parse', () => {
                // When the controller is destroyed, give the original content
                // back to the element. These are the same nodes, so what the
                // outer element bound to them keeps working after a move.
                controllerEvents.on('destroy', () => {
                    for (const slot of controllerRoot.querySelectorAll(
                        name
                    ) as Iterable<SlotComponent>) {
                        // The browser calls this too, but only later.
                        if (slot._slotInfo == slotInfo) {
                            slot.disconnectedCallback();
                        }
                    }

                    controllerRoot.innerHTML = '';
                    controllerRoot.append(...Obj.values(slotInfo.n));
                });

                // Track information necessary for the slot-like custom element
                const slotInfo = metadataElementSlotContent(controllerRoot, {
                    // Event emitter
                    e: new Emitter(),

                    // Slots - named ones are set as additional properties. Unnamed
                    // slot content is combined into the '' fragment.
                    n: {
                        '': createDocumentFragment(),
                    },

                    // Scope for the <slot-like> element.
                    s: getScope(getParent(controllerHost) as Node),
                });

                // Grab all content for named slots
                for (const child of [
                    ...controllerRoot.querySelectorAll('[slot]'),
                ]) {
                    getFragment(
                        slotInfo,
                        getAttribute(child, 'slot') || ''
                    ).append(child);
                }

                // Now collect everything else and add it to the default slot
                for (const child of [...controllerRoot.childNodes]) {
                    slotInfo.n[''].append(child);
                }
            });
        }
    });

    // Rewrite templates for custom elements that use slots in light DOM.
    const rewrite = (
        _baseClass: new () => HTMLElement,
        controllerConstructor: ControllerConstructor,
        config: CustomElementConfigInternal
    ) => {
        if (!config.useShadow) {
            let rewrittenSlotElement = false;
            let foundSlotLikeElement = false;
            const template = createTemplate(config.template);
            const treeWalker = createTreeWalker(template.content, 0x01);
            let currentNode: HTMLElement | null;

            while ((currentNode = treeWalker.nextNode() as HTMLElement)) {
                // Change DOM elements in the template from <slot> to the
                // <slot-like>
                if (currentNode.nodeName == 'SLOT') {
                    rewrittenSlotElement = true;
                    const slotLike = createElement(name);

                    for (const attr of currentNode.attributes) {
                        setAttribute(slotLike, attr.name, attr.value);
                    }

                    treeWalker.previousNode() as HTMLElement;
                    slotLike.append(...currentNode.childNodes);
                    currentNode.replaceWith(slotLike);
                } else if (currentNode.nodeName == name.toUpperCase()) {
                    foundSlotLikeElement = true;
                }
            }

            if (rewrittenSlotElement) {
                config.template = template.innerHTML;
            }

            if (rewrittenSlotElement || foundSlotLikeElement) {
                needsSlotPolyfill.add(controllerConstructor);
            }
        }
    };
    for (const info of allComponents) {
        rewrite(...info);
    }
    events.on('component', rewrite);
};
