import { bind } from '../bindings.js';
import { Controller } from '../controller-types.js';
import { entries, setAttribute } from '../util.js';
import { GeneralDirective } from './types.js';
import { parse } from '../parse.js';
import { toggleClass } from '../elements.js';

export const hashClassDirective: GeneralDirective = (
    controller: Controller,
    node: HTMLElement,
    attrValue: string,
    attrName: string
) => {
    bind(controller, node, parse.js(attrValue), classes => {
        for (const [key, value] of entries(classes)) {
            // value can be undefined, but in this context it should be forced
            // to be a boolean. An undefined value here means to remove the
            // class, not toggle the class.
            toggleClass(node, key, !!value);
        }
    });
    setAttribute(node, attrName);
};
