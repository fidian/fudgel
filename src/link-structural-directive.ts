import { doc } from './elements.js';
import { structuralDirectives } from './directive/index.js';
import { getAttribute, Obj, setAttribute } from './util.js';
import { throwError } from './errors.js';

// Returns nothing when the element has no structural directive, 1 when it had
// one, and 2 when it had one and was the last node to walk.
export const linkStructuralDirective = (
    controller: Object,
    treeWalker: TreeWalker,
    currentNode: HTMLElement
): void | 1 | 2 => {
    let name: string | undefined;

    for (const key of Obj.keys(structuralDirectives)) {
        if (currentNode.hasAttribute(key)) {
            // Only allow one structural directive on an element
            if (name) {
                throwError(`${name} breaks ${key}`);
            }

            name = key;
        }
    }

    if (name) {
        // Create a comment anchor and insert before current node.
        const value = getAttribute(currentNode, name)!;
        const anchor = doc.createComment(`${name}=${JSON.stringify(value)}`);
        currentNode.before(anchor);

        // Move tree walker to the anchor, then pull currentNode out of
        // DOM.
        treeWalker.previousNode();
        currentNode.remove();

        // Move tree walker to the next node. Processing the directive will
        // modify the DOM between the anchor and the current tree walker node.
        const next = treeWalker.nextNode();

        // Remove star directives here so infinite loops are avoided.
        setAttribute(currentNode, name);

        // Applying the directive may automatically append elements after the anchor.
        structuralDirectives[name](
            controller,
            anchor,
            currentNode,
            value,
            name
        );

        if (!next) {
            // Nothing followed the anchor, so nothing is left to walk.
            // Stepping back would land inside the clones the directive
            // just linked and walk them a second time, re-reading any
            // braces in the data they rendered as expressions.
            return 2;
        }

        // Move back one node so the next loop will process the node we're
        // currently pointing at.
        treeWalker.previousNode();

        return 1;
    }
};
