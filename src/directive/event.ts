import { Controller } from '../controller-types.js';
import { dashToCamel, pascalToDash, setAttribute, Obj } from '../util.js';
import { doc, win } from '../elements.js';
import { GeneralDirective } from './types.js';
import { getScope } from '../scope.js';
import { parse } from '../parse.js';
import { newSet } from '../sets.js';
import { whenRemoved } from '../bindings.js';

// The guards come from Vue.js, an excellent framework.
type KeyedEvent = KeyboardEvent | MouseEvent | TouchEvent;

// When these return truthy values, the guard will STOP and not call the callback.
//
// Not all modifiers make it to the modifier set. Some are entirely handled before the event handler is fired, thus those are removed. The following event modifiers are handled outside of the guards: 'passive', 'capture', 'once', 'window', and 'document'.
//
// Some modifiers are processed before the event listener is set up but are still needed as a guard. These are: 'self' and 'outside'.
type Guard = (
    e: Event,
    node: HTMLElement,
    modifierSet: Set<string>,
    modifier: string
) => void | boolean;
const modifierGuards: Record<string, Guard> = {
    // Actions
    stop: e => e.stopPropagation(),
    prevent: e => e.preventDefault(),

    // Targeting
    self: (e, node) => e.target !== node,
    // The target seen from the document is the host of a shadow root, so
    // look at the whole path.
    outside: (e, node) => e.composedPath().includes(node),

    // Key modifiers
    ctrl: e => !(e as KeyedEvent).ctrlKey,
    shift: e => !(e as KeyedEvent).shiftKey,
    alt: e => !(e as KeyedEvent).altKey,
    meta: e => !(e as KeyedEvent).metaKey,
    left: e => (e as MouseEvent).button != 0,
    middle: e => (e as MouseEvent).button != 1,
    right: e => (e as MouseEvent).button != 2,
    exact: (e, _node, modifierSet) =>
        ['ctrl', 'shift', 'alt', 'meta'].some(
            m => (e as any)[`${m}Key`] && !modifierSet.has(m)
        ),
};

// Any other modifier is the name or the code of a key.
const keyGuard: Guard = (e, _node, _modifierSet, modifier) => {
    // Browsers dispatch key events without a key when they fill in a form.
    const key = (e as KeyboardEvent).key || '';
    const code = modifier.match(/^code-(\d+)$/);

    return code
        ? key != String.fromCodePoint(+code[1])
        : (key == ' ' ? 'space' : pascalToDash(key)) != modifier;
};

export const eventDirective: GeneralDirective = (
    controller: Controller,
    node: HTMLElement,
    attrValue: string,
    attrName: string
) => {
    // Modifiers keep their dashes ("arrow-left"); only the event name is
    // converted, and the attribute's own spelling is listened for as well
    // so a dashed event from another library ("sl-change") can be heard.
    const [rawName, ...modifiers] = attrName.slice(1).split('.');
    const eventName = dashToCamel(rawName);
    const scope = Obj.create(getScope(node));
    const parsed = parse.js(attrValue);
    const options: AddEventListenerOptions = {};
    const modifierSet = newSet(modifiers);
    let eventTarget: Node | Window | Document = node;

    for (const item of ['passive', 'capture'] as const) {
        if (modifierSet.delete(item)) {
            options[item] = true;
        }
    }

    // Not an option for the browser, which would remove the listener after an
    // event that another modifier rejects.
    const once = modifierSet.delete('once');

    if (modifierSet.delete('window')) {
        eventTarget = win;
    }

    // Do not delete 'outside' because the modifierGuards handles it
    // during event processing.
    //
    // Be careful with this logic. We are intentionally removing 'document' if
    // it exists in the set, but preserving 'outside'.
    if (modifierSet.delete('document') || modifierSet.has('outside')) {
        eventTarget = doc;
    }

    const listener = (event: Event) => {
        for (const modifier of modifierSet) {
            const guard = modifierGuards[modifier] || keyGuard;

            if (guard(event, node, modifierSet, modifier)) {
                return;
            }
        }

        once && remove();
        scope.$event = event;
        parsed[0](scope, controller);
    };

    const names = newSet([eventName, rawName]);
    const remove = () => {
        for (const name of names) {
            eventTarget.removeEventListener(name, listener, options);
        }
    };

    for (const name of names) {
        eventTarget.addEventListener(name, listener, options);
    }

    // A listener on the window or document would otherwise outlive the
    // element, and keep firing for it, forever.
    whenRemoved(controller, node, [remove]);
    setAttribute(node, attrName);
};
