import { bind } from '../bindings.js';
import { Controller } from '../controller-types.js';
import { GeneralDirective } from './types.js';
import { parse } from '../parse.js';
import { setAttribute } from '../util.js';

export const attributeDirective: GeneralDirective = (
    controller: Controller,
    node: HTMLElement,
    attrValue: string,
    attrName: string
) => {
    const parsed = parse.attr(attrValue);

    if (parsed) {
        bind(controller, node, parsed, value =>
            setAttribute(node, attrName, value)
        );
    }
};
