import { doc } from './elements.js';
import { Obj } from './util.js';
import { shorthandWeakMap } from './maps.js';
import { metadata } from './symbols.js';

const elementToScope = shorthandWeakMap<Node, Scope>();

export type Scope = Record<string | symbol, any>;

// When running getScope during initial node linking, the node is not yet
// attached to a parent, so it will not accidentally pick up the parent's
// scope.
export const getScope = (node: Node): Scope => {
    let scope: Scope | undefined;

    for (let n: Node | null = node; n && !scope; n = n.parentNode) {
        scope = elementToScope(n);
    }

    // No prototype, so names like "toString" reach the controller.
    return scope || elementToScope(doc.body) || elementToScope(doc.body, {
        __proto__: null,
        [metadata]: true,
    } as Scope);
}

export const childScope = (parentScope: Scope, childNode: Node): Scope =>
    elementToScope(childNode, Obj.create(parentScope));
