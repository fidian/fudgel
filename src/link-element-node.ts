import { generalDirectives } from './directive/index.js';

export const linkElementNode = (
    controller: Object,
    currentNode: HTMLElement
): void => {
    for (const attr of [...currentNode.attributes]) {
        const attrName = attr.name;
        
        // Structural directives (those starting with '*') are applied
        // earlier and have been removed by this point.
        const applyDirective =
            generalDirectives[attrName] ||
            generalDirectives[attrName[0]] ||
            generalDirectives[''];

        applyDirective && applyDirective(
            controller,
            currentNode,
            attr.value,
            attrName
        );
    }
};
