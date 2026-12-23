import { bind } from '../bindings.js';
import { Controller } from '../controller-types.js';
import { dashToCamel, setAttribute } from '../util.js';
import { GeneralDirective } from './types.js';
import { parse } from '../parse.js';

export const propertyDirective: GeneralDirective = (
    controller: Controller,
    node: HTMLElement,
    attrValue: string,
    attrName: string
) => {
    const prop = dashToCamel(attrName.slice(1));
    bind(controller, node, parse.js(attrValue), value => {
        (node as any)[prop] = value;
    });
    setAttribute(node, attrName);
};
