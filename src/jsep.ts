import { hasOwn, Obj } from './util.js';
import { win } from './elements.js';
import { throwError } from './errors.js';
import { newSet } from './sets.js';

// JavaScript Expression Parser (JSEP)
// Based on the NPM package `jsep` by Stephen Oney
//
// All functions starting with "gobble" will remove spaces after getting
// the token or expression it's designed to handle. They throw when there is
// nothing for them to get.

// The objects that are searched for names, first match wins. Every evaluation
// has its own list. While it runs, `c` is the object that the latest value was
// read from, which is the context when that value is called as a function.
type Roots = object[] & { c?: any };

// What every part of an expression is turned into.
type ValueProvider = (roots: Roots) => any;

// This is passed back to the caller of parse()
export type ValueProviderRoot = [(...roots: object[]) => any, Set<string>];

// Global variables used during synchronous parsing.
let expr = ''; // The expression to parse
let index = 0; // Current index
let char: string | undefined; // Character at the current index
let bindings: Set<string>; // The names looked up in the roots

// String literal escape codes that do not map to the same character.
// Eg. "\z" maps to "z" - those don't need to be listed.
const escapeCodes: { [key: string]: string } = {
    b: '\b',
    f: '\f',
    n: '\n',
    r: '\r',
    t: '\t',
    v: '\v',
};

// Sticky patterns for the tokens, tested at the current index.
const identifierPattern = /(?!\d)[\w$\x80-\uffff]+/y;
// No letter, digit or dot may follow. (".e5" is let through and is NaN.)
const numberPattern =
    /(?=\d|\.[\de])\d*\.?\d*(e[+-]?\d+)?(?![\w$.\x80-\uffff])/iy;
const stringPattern = /(['"])(\\.|[^\\])*?\1/sy;
// As in JavaScript, a digit makes it a conditional: `a?.5:1` is `a ? .5 : 1`.
const optionalPattern = /\?\.(?!\d)/y;

// Unary operators that take a single argument to the right of the operator
const unaryOps: {
    [key: string]: (arg: ValueProvider) => ValueProvider;
} = {
    '-': arg => roots => -arg(roots),
    '!': arg => roots => !arg(roots),
    '~': arg => roots => ~arg(roots),
    '+': arg => roots => +arg(roots),
    typeof: arg => roots => typeof arg(roots),
};

const nullish = (value: any, roots: Roots, right: ValueProvider) =>
    value == null ? right(roots) : value;

// The result of these operators can be a function, but not a method:
// `(a.b || c)()` has no context.
const withoutContext = (roots: Roots, value: any) => {
    roots.c = undefined;

    return value;
};

// Binary operators that take two arguments. Precendence matters for these.
// These are sorted in a special way, so iterating across these would find the
// longest match first. This is especially evident with precedence 9 and 10
// operators.
type BinaryOp = [
    number, // precedence
    (
        left: ValueProvider,
        right: ValueProvider
    ) => ValueProvider
];
const binaryOps: { [key: string]: BinaryOp } = {
    // https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/Operator_precedence
    // 1 Skip: , (comma)
    // 2 Skip: ...x, yield, =>, x?y:z, assignments
    '||': [3, (left, right) => roots => withoutContext(roots, left(roots) || right(roots))],
    '??': [3, (left, right) => roots => withoutContext(roots, nullish(left(roots), roots, right))],
    '&&': [4, (left, right) => roots => withoutContext(roots, left(roots) && right(roots))],
    '|': [5, (left, right) => roots => left(roots) | right(roots)], // After ||
    '^': [6, (left, right) => roots => left(roots) ^ right(roots)],
    '&': [7, (left, right) => roots => left(roots) & right(roots)], // After &&
    '===': [8, (left, right) => roots => left(roots) === right(roots)],
    '==': [8, (left, right) => roots => left(roots) == right(roots)], // After ===
    '!==': [8, (left, right) => roots => left(roots) !== right(roots)],
    '!=': [8, (left, right) => roots => left(roots) != right(roots)], // After !==
    '<<': [10, (left, right) => roots => left(roots) << right(roots)], // Forced earlier
    '>>>': [10, (left, right) => roots => left(roots) >>> right(roots)], // Forced earlier
    '>>': [10, (left, right) => roots => left(roots) >> right(roots)], // After >>>
    '<=': [9, (left, right) => roots => left(roots) <= right(roots)], // After <<
    '<': [9, (left, right) => roots => left(roots) < right(roots)], // After <=
    '>=': [9, (left, right) => roots => left(roots) >= right(roots)], // After >>
    '>': [9, (left, right) => roots => left(roots) > right(roots)], // After >
    instanceof: [
        9,
        (left, right) => roots => left(roots) instanceof right(roots),
    ],
    in: [9, (left, right) => roots => left(roots) in right(roots)], // After instanceof
    '+': [11, (left, right) => roots => left(roots) + right(roots)],
    '-': [11, (left, right) => roots => left(roots) - right(roots)],
    '**': [13, (left, right) => roots => left(roots) ** right(roots)], // right-to-left, forced earlier
    '*': [12, (left, right) => roots => left(roots) * right(roots)], // After *
    '/': [12, (left, right) => roots => left(roots) / right(roots)],
    '%': [12, (left, right) => roots => left(roots) % right(roots)],
    // 14 Skip: these are unary
    // 15 Skip: these are unary
    // 16 Skip: new
};

// Literals - when encountered, they are replaced with their value.
const literals: { [key: string]: any } = {
    true: true,
    false: false,
    null: null,
    undefined: undefined,
};

// Parses an expression. Always returns a ValueProviderRoot, which is a tuple:
// [function, Set<string>].  The function takes a list of objects that are
// searched for root values and returns a value. The returned set lists the
// bound properties that the function uses.
export const jsep = (exprToParse: string): ValueProviderRoot => {
    // Assign to global variables
    expr = exprToParse;
    index = 0;
    bindings = newSet();
    let result: ValueProvider = () => {};

    try {
        advance(0);

        if (char) {
            const parsed = gobbleExpression();

            if (char) {
                throwJsepError();
            }

            result = parsed;
        }
    } catch (_ignore) {
        bindings = newSet();
    }

    return [(...roots: object[]) => result(roots), bindings];
};

// Move ahead in the expression, then past any whitespace.
const advance = (n: number) => {
    index += n;

    // At the end, this looks for "undefined", which is not in the string.
    while (' \t\n\r'.includes((char = expr[index]))) {
        index += 1;
    }
};

const throwJsepError = () => {
    throwError(`Parse error at index ${index}: ${expr}`);
};

// Get what a pattern matches at the current index, or an empty string.
const match = (pattern: RegExp) => {
    pattern.lastIndex = index;

    return (pattern.exec(expr) || [''])[0];
};

const gobble = (pattern: RegExp) => {
    const token = match(pattern);
    advance(token.length);

    return token;
};

const gobbleChar = (expected: string) => {
    if (char != expected) {
        throwJsepError();
    }

    advance(1);
};

const gobbleIdentifier = () => gobble(identifierPattern) || (throwJsepError() as never);

const gobbleStringLiteral = () =>
    gobble(stringPattern)
        .slice(1, -1)
        .replace(/\\(.)/gs, (_match, c) => escapeCodes[c] || c);

// Look up a name in the roots, or else in the window.
const rootProvider = (name: string): ValueProvider => {
    bindings.add(name);

    return roots => {
        for (const root of roots) {
            // "in" searches the object and its prototype chain
            if (name in root) {
                return ((roots.c = root) as any)[name];
            }
        }

        return (roots.c = win)[name as any];
    };
};

// An expression is a binary expression, optionally followed by `? a : b`.
const gobbleExpression = (): ValueProvider => {
    const test = gobbleBinaryExpression(0);

    // Optional chaining was already consumed by gobbleTokenProperty, so a '?'
    // here starts a conditional.
    if (char == '?') {
        advance(1);
        const consequent = gobbleExpression();
        gobbleChar(':');
        const alternate = gobbleExpression();

        return roots => (test(roots) ? consequent(roots) : alternate(roots));
    }

    return test;
};

// Get a value and all operators after it that bind tighter than `precedence`,
// each with its own right side.
const gobbleBinaryExpression = (precedence: number): ValueProvider => {
    let left = gobbleToken();

    for (;;) {
        const op = findOperator(binaryOps);
        const [opPrecedence, combine] = binaryOps[op] || [0];

        if (opPrecedence <= precedence) {
            return left;
        }

        advance(op.length);
        // The right side takes operators of equal precedence only when they
        // are right-to-left.
        left = combine!(
            left,
            gobbleBinaryExpression(op == '**' ? opPrecedence - 1 : opPrecedence)
        );
    }
};

// Find which key of the object is at the current position in expr, if any.
// The keys must be sorted so longer keys are first. An operator made of
// letters has to be the whole word.
const findOperator = (operators: Record<string, any>) => {
    const word = match(identifierPattern);

    return Obj.keys(operators).find(
        op => (word ? word == op : expr.startsWith(op, index))
    )!;
};

const gobbleToken = (): ValueProvider => {
    let node: ValueProvider;
    const number = gobble(numberPattern);

    if (number) {
        return () => +number;
    }

    if (char == '(') {
        advance(1);
        node = gobbleExpression();
        gobbleChar(')');
    } else if (match(stringPattern)) {
        const str = gobbleStringLiteral();
        node = () => str;
    } else if (char == '[') {
        node = gobbleArguments(']');
    } else if (char == '{') {
        node = gobbleObjectLiteral();
    } else {
        const op = findOperator(unaryOps);

        if (op) {
            advance(op.length);

            return unaryOps[op](gobbleToken());
        }

        const identifier = gobbleIdentifier();
        node = hasOwn(literals, identifier)
            ? () => literals[identifier]
            : rootProvider(identifier);
    }

    return gobbleTokenProperty(node);
};

// A chain of property accesses and calls: `a.b[c](d)?.e`. Each step is
// evaluated against the value of the one before it. A `?.` is recorded as a
// 0 in the list of steps; when it finds null or undefined, the rest of the
// chain is skipped, as in JavaScript, so `a?.b.c` is undefined when `a` is.
// A parenthesized expression is its own chain, so `(a?.b).c` still throws.
const gobbleTokenProperty = (node: ValueProvider): ValueProvider => {
    const steps: (((value: any, roots: Roots) => any) | 0)[] = [];

    for (;;) {
        // `?.[` and `?.(` are handled below
        const optional = char == '?' && gobble(optionalPattern);

        if (optional) {
            steps.push(0);
        }

        if (char == '(') {
            const args = gobbleArguments(')');
            steps.push((value, roots) =>
                withoutContext(roots, value.apply(roots.c, args(roots)))
            );
        } else {
            let key: ValueProvider;

            if (char == '[') {
                advance(1);
                key = gobbleExpression();
                gobbleChar(']');
            } else if (optional || char == '.') {
                // The name is right after "?."
                optional || advance(1);
                const identifier = gobbleIdentifier();
                key = () => identifier;
            } else {
                break;
            }

            steps.push((value, roots) => {
                const result = value[key(roots)];
                roots.c = value;

                return result;
            });
        }
    }

    return steps[0] == undefined
        ? node
        : roots => {
              let value = node(roots);

              for (const step of steps) {
                  if (step) {
                      value = step(value, roots);
                  } else if (value == null) {
                      // This is true for undefined and null, false for
                      // everything else (including false, 0, and empty
                      // string).
                      return;
                  }
              }

              return value;
          };
};

// Items separated by commas. The last one may have a comma after it.
const gobbleList = (terminator: string, gobbleItem: VoidFunction) => {
    advance(1);

    while (char != terminator) {
        gobbleItem();

        if (char != terminator) {
            gobbleChar(',');
        }
    }

    advance(1);
};

// The arguments of a call, or an array literal, which may skip items.
const gobbleArguments = (terminator: string): ValueProvider => {
    const args: ValueProvider[] = [];
    gobbleList(terminator, () =>
        args.push(
            terminator == ']' && char == ',' ? () => {} : gobbleExpression()
        )
    );

    return roots => args.map(arg => arg(roots));
};

const gobbleObjectLiteral = (): ValueProvider => {
    const props: [ValueProvider, ValueProvider][] = [];
    gobbleList('}', () => {
        const number = gobble(numberPattern);
        let name: ValueProvider = () => +number;

        if (char == '[' && !number) {
            advance(1);
            name = gobbleExpression();
            gobbleChar(']');
        } else if (!number) {
            const key = match(stringPattern)
                ? gobbleStringLiteral()
                : gobbleIdentifier();
            name = () => key;

            if (key && char != ':') {
                props.push([name, rootProvider(key)]);

                return;
            }
        }

        gobbleChar(':');
        props.push([name, gobbleExpression()]);
    });

    return roots => {
        const obj: { [key: string]: any } = {};

        for (const [name, value] of props) {
            obj[name(roots)] = value(roots);
        }

        return obj;
    };
};
