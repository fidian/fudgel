import { shorthandWeakMap } from './maps.js';
import { newSet } from './sets.js';

// The observer of a root and the checks to run when nodes are added to it.
const rootObservers = shorthandWeakMap<
    Node,
    [MutationObserver, Set<VoidFunction>]
>();
const DOMContentLoaded = 'DOMContentLoaded';

// When web components are added dynamically, they are automatically ready.
// However, when they are added during initial HTML load, the web component's
// child elements may not be added or may be added in phases. This function
// waits and determines when the child nodes are ready.
//
// Elements using a shadow DOM are always considered ready because they don't
// need or can't really access projected content from slots.
export const whenParsed = (
    element: HTMLElement,
    root: HTMLElement | ShadowRoot,
    callback: () => void
) => {
    const ownerDocument = element.ownerDocument;
    const isReady = () => {
        let node: Node | null = element;

        do {
            if (node.nextSibling) {
                return true;
            }
        } while ((node = node.parentNode));

        // Returns undefined, which is falsy
    };

    // Check if enough of the document is already loaded/parsed.
    // 1. If using a shadow root, we are always ready.
    // 2. If the document is not "loading", then it is ready enough. "loading"
    // means content is still being added. "interactive" and "complete" are
    // both good enough for DOM manipulation.
    // 3. If any parent of the element has a next sibling, then the element
    // must have been parsed already.
    if (
        root != element ||
        ownerDocument.readyState != 'loading' ||
        isReady()
    ) {
        // queueMicrotask isn't supported widely enough yet.
        Promise.resolve().then(callback);
    } else {
        // Watch for node changes anywhere in the root. When the document
        // loads, the element is ready no matter what.
        const mutationRoot = element.getRootNode();
        let info = rootObservers(mutationRoot);

        if (!info) {
            const checks = newSet<VoidFunction>();
            info = rootObservers(mutationRoot, [
                new MutationObserver(() => {
                    for (const cb of [...checks]) {
                        cb();
                    }
                }),
                checks,
            ]);
        }

        const [observer, checks] = info;
        const check = (loaded?: Event) => {
            if (loaded || isReady()) {
                ownerDocument.removeEventListener(DOMContentLoaded, check);
                checks.delete(check);
                checks.size || observer.disconnect();
                callback();
            }
        };
        ownerDocument.addEventListener(DOMContentLoaded, check);
        checks.add(check);
        // Observing the same root again changes nothing.
        observer.observe(mutationRoot, {
            childList: true,
            subtree: true,
        });
    }
};
