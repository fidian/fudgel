import { bind } from './bindings.js';
import { parse } from './parse.js';

export const linkTextNode = (controller: Object, currentNode: Text) => {
    const parsed = parse.text(currentNode.textContent || '');

    if (parsed) {
        bind(controller, currentNode, parsed, value => {
            currentNode.nodeValue = value;
        });
    }
}
