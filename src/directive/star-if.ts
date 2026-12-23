import { bind } from '../bindings.js';
import { childScope } from '../scope.js';
import { cloneNode } from '../elements.js';
import { Controller } from '../controller-types.js';
import { link, unlink } from '../link-unlink.js';
import { parse } from '../parse.js';
import { StructuralDirective } from './types.js';

export const starIfDirective: StructuralDirective = (
    controller: Controller,
    anchor: Comment,
    source: HTMLElement,
    attrValue: string
) => {
    let activeNode: HTMLElement | null = null;
    bind(controller, anchor, parse.js(attrValue), (value, scope) => {
        if (value) {
            if (!activeNode) {
                // Add
                activeNode = cloneNode(source);
                childScope(scope, activeNode);
                link(controller, activeNode);
                anchor.after(activeNode);
            }
        } else {
            if (activeNode) {
                // Remove
                unlink(controller, activeNode);
                activeNode.remove();
                activeNode = null;
            }
        }
    });
};
