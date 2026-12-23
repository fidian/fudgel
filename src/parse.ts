import { jsep, ValueProviderRoot } from './jsep.js';
import { newSet } from './sets.js';

/**
 * Simplistic memoize for single-argument functions.
 */
const memoize = <IN, OUT>(fn: (arg: IN) => OUT): ((arg: IN) => OUT) => {
    const cache = new Map<IN, OUT>();

    return (arg: IN): OUT =>
        cache.has(arg) ? cache.get(arg)! : cache.set(arg, fn(arg)).get(arg)!;
};


/**
 * Parse text with embedded expressions wrapped in {{ and }}.
 *
 * Returns null if no expressions found. Otherwise returns a function that
 * takes root objects and generates the string, and the set of binding strings.
 *
 * With `keepBoolean`, text that is one expression and nothing else may also
 * return a boolean. Null and undefined then become false.
 */
const parseText = (
    text: string,
    keepBoolean?: boolean
): ValueProviderRoot | null => {
    // Alternates between literal text and expressions
    const chunks: any[] = text.split(/{{(.*?)}}/s);

    if (chunks.length < 2) {
        return null;
    }

    let binds = newSet<string>();
    keepBoolean = keepBoolean && chunks.length == 3 && !chunks[0] && !chunks[2];

    for (let i = 1; i < chunks.length; i += 2) {
        const parsed = parse.js(chunks[i]);
        chunks[i] = parsed[0];
        binds = newSet([...binds, ...parsed[1]]);
    }

    return [
        (...roots) => {
            // join() turns null and undefined into nothing
            const values = chunks.map((x, i) => (i % 2 ? x(...roots) : x));
            const first = values[1];

            return keepBoolean && (first == null || first === !!first)
                ? !!first
                : values.join('');
        },
        binds,
    ];
};

// Parsing functions with memoization for speed.
// Either returns null for an unparsable string or a ValueProviderRoot.
// ValueProviderRoot is an array where [0] is a function that takes a root object
// and returns a value, and [1] is an array of binding strings.
export const parse = {
    attr: memoize((text: string) => parseText(text, true)), // Like .text() but can also return booleans
    js: memoize(jsep), // Parses JavaScript and returns any value
    text: memoize((text: string) => parseText(text)), // Returns string values
};
