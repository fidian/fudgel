(function (global, factory) {
    typeof exports === 'object' && typeof module !== 'undefined' ? factory(exports) :
    typeof define === 'function' && define.amd ? define(['exports'], factory) :
    (global = typeof globalThis !== 'undefined' ? globalThis : global || self, factory(global.Fudgel = {}));
})(this, (function (exports) { 'use strict';

    const newSet = (list) => new Set(list);

    const allComponents = /*@__PURE__*/ newSet();

    const allControllers = /*@__PURE__*/ newSet();

    // CustomElement[metadata] -> Controller
    // Controller[metadata] -> ControllerMetadata (events, host, root)
    // Scope[metadata] -> true if global scope
    const metadata = Symbol();

    class Emitter {
        constructor() {
            this._m = new Map();
        }
        // Emits a value to all event listeners. If one listener removes a later
        // listener from the list, the later listener will still be called.
        emit(name, ...data) {
            for (const cb of [...(this._m.get(name) || [])]) {
                cb(...data);
            }
        }
        off(name, callback) {
            const set = this._m.get(name);
            if (set) {
                set.delete(callback);
                if (!set.size) {
                    this._m.delete(name);
                }
            }
        }
        on(name, callback) {
            (this._m.get(name) || this._m.set(name, newSet()).get(name)).add(callback);
            return () => this.off(name, callback);
        }
    }

    const events = new Emitter();

    const lifecycle = (controller, stage, ...args) => {
        var _a;
        events.emit(stage, controller, ...args);
        controller[metadata] && controller[metadata].events.emit(stage, ...args);
        (_a = controller[`on${stage[0].toUpperCase()}${stage.slice(1)}`]) === null || _a === void 0 ? void 0 : _a.call(controller, ...args);
    };

    const emit = (source, eventName, detail, customEventInit = {}) => {
        const e = source instanceof Element ? source : source[metadata] && source[metadata].host;
        if (e) {
            e.dispatchEvent(new CustomEvent(eventName, {
                bubbles: true,
                cancelable: false,
                composed: true, // To go outside a shadow root
                detail,
                ...customEventInit,
            }));
        }
    };
    const update = (controller) => {
        if (controller) {
            // Without metadata, its element was removed; nothing to update.
            controller[metadata] && updateController(controller);
        }
        else {
            for (const registeredController of allControllers) {
                updateController(registeredController);
            }
        }
    };
    const updateController = (controller) => {
        // Mark all attributes and properties as being changed so internals get
        // updated. Necessary when deeply nested objects are passed as input
        // properties to directives and are updated in scopes.
        const { attr, prop } = controller[metadata];
        // Only trigger updates once per property, so deduplicate names here
        for (const name of newSet([...prop, ...attr])) {
            lifecycle(controller, 'change', name, controller[name], controller[name]);
        }
        // Update all bound functions
        controller[metadata] && controller[metadata].events.emit('update');
    };

    const Obj = Object;
    // Convert dashed-string to camelCaseString
    const dashToCamel = (dashed) => dashed.replace(/-(\p{Ll})/gu, match => match[1].toUpperCase());
    // Convert camelCaseString to dashed-string
    const camelToDash = (camel) => camel.replace(/\p{Lu}/gu, match => `-${match[0]}`.toLowerCase());
    // Convert PascalCaseString to dashed-string, used when removing a leading
    // portion of a camel case string, such as "on" from "onClick"
    const pascalToDash = (pascal) => camelToDash(pascal.replace(/^\p{Lu}/gu, match => match.toLowerCase()));
    const isString = (x) => typeof x == 'string';
    const isFunction = (x) => typeof x == 'function';
    const getAttribute = (node, name) => node.getAttribute(name);
    const hasOwn = (obj, prop) => Obj.prototype.hasOwnProperty.call(obj, prop);
    // In the future, we could use the newer method. As of right now, it's only
    // been around a couple years.
    // Obj.hasOwn(obj, prop);
    const setAttribute = (node, name, value) => {
        if (value === true) {
            value = '';
        }
        if (isString(value)) {
            node.setAttribute(name, value);
        }
        else {
            node.removeAttribute(name);
        }
    };
    // Return [key, value] pairs for a Map, Set, array, other iterable, or plain
    // object. Only a real iterable is trusted to have an entries() method; a
    // plain object may carry any key, including one called "entries".
    const entries = (x) => isFunction(x && x[Symbol.iterator])
        ? // Map, Set, Array and NodeList have entries(); spread the rest.
            (isFunction(x.entries) ? x : [...x]).entries()
        : Obj.entries(x || {});
    const isTemplate = (node) => node.nodeName == 'TEMPLATE';

    /**
     * Shorthands for creating elements. Using these is better for minification.
     *
     * `win` falls back to the global object so the library can be imported where
     * there is no window, such as a Node test of a service that uses `di()` or
     * of the expression parser. `doc` is then undefined, and every DOM path stays
     * unreachable until a component is defined in a real browser.
     */
    const win = (typeof window != 'undefined' ? window : globalThis);
    const doc = win.document;
    const cloneNode = (node) => node.cloneNode(true);
    const createElement = (name) => doc.createElement(name);
    const createDocumentFragment = () => doc.createDocumentFragment();
    const createTemplate = (html) => {
        const template = createElement('template');
        template.innerHTML = html;
        return template;
    };
    // NodeFilter.SHOW_ELEMENT = 0x01
    // NodeFilter.SHOW_TEXT = 0x04
    // NodeFilter.SHOW_COMMENT = 0x80 - necessary for structural directives
    const createTreeWalker = (root, filter) => doc.createTreeWalker(root, filter);
    // A style sheet that a Content-Security-Policy without inline styles allows.
    const constructSheet = (css) => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(css);
        return sheet;
    };
    const sandboxStyleRules = (css) => {
        const sandbox = doc.implementation.createHTMLDocument('');
        const style = sandbox.createElement('style');
        style.textContent = css;
        sandbox.body.append(style);
        // The sandbox inherits the page's Content-Security-Policy. Without inline
        // styles, the element has no sheet.
        return (style.sheet || constructSheet(css)).cssRules;
    };
    const toggleClass = (node, className, force) => node.classList.toggle(className, force);

    const shorthandWeakMap = () => {
        const map = new WeakMap();
        const fn = (key, value) => (value ? map.set(key, value) : map).get(key);
        return fn;
    };

    const elementToScope = shorthandWeakMap();
    // When running getScope during initial node linking, the node is not yet
    // attached to a parent, so it will not accidentally pick up the parent's
    // scope.
    const getScope = (node) => {
        let scope;
        for (let n = node; n && !scope; n = n.parentNode) {
            scope = elementToScope(n);
        }
        // No prototype, so names like "toString" reach the controller.
        return scope || elementToScope(doc.body) || elementToScope(doc.body, {
            __proto__: null,
            [metadata]: true,
        });
    };
    const childScope = (parentScope, childNode) => elementToScope(childNode, Obj.create(parentScope));

    const patchedSetters = shorthandWeakMap();
    const removeSetters = (obj) => {
        for (const callbacks of Obj.values(patchedSetters(obj) || {})) {
            callbacks.clear();
        }
    };
    // Watch assignments to obj[property]. Returns a function that stops watching.
    const patchSetter = (obj, property, callback) => {
        const trackingObject = patchedSetters(obj) || patchedSetters(obj, Obj.create(null));
        let callbacks = trackingObject[property];
        if (!callbacks) {
            callbacks = trackingObject[property] = newSet();
            // Find the property wherever it is defined so an accessor, on the
            // instance or on the prototype, keeps being an accessor rather than
            // a value copied once at bind time.
            let proto = obj;
            let desc;
            while (proto &&
                !(desc = Obj.getOwnPropertyDescriptor(proto, property))) {
                proto = Obj.getPrototypeOf(proto);
            }
            const { get, set } = desc || {};
            let value = get ? undefined : obj[property];
            const read = function () {
                return get ? get.call(this) : value;
            };
            Obj.defineProperty(obj, property, {
                configurable: true,
                get: read,
                set(newValue) {
                    const oldValue = read.call(this);
                    // Distinguish between different NaN values or +0 and -0.
                    if (!Obj.is(newValue, oldValue)) {
                        set ? set.call(this, newValue) : get || (value = newValue);
                        // Walk a copy: a callback may tear down content whose
                        // callbacks are still ahead in the set (skip those) or
                        // build content that adds callbacks (leave those for the
                        // next change; they were just evaluated).
                        for (const cb of [...callbacks]) {
                            callbacks.has(cb) && cb(newValue, oldValue);
                        }
                    }
                },
            });
        }
        callbacks.add(callback);
        return () => callbacks.delete(callback);
    };

    // Run every cleanup once, when a directive removes `node` or the controller is
    // destroyed, and drop the listeners that were waiting for that moment.
    const whenRemoved = (controller, node, cleanups) => {
        const done = () => {
            for (const cleanup of cleanups) {
                cleanup && cleanup();
            }
        };
        cleanups.push(listen(controller, 'unlink', (removedNode) => {
            if (removedNode.contains(node)) {
                done();
            }
        }), listen(controller, 'destroy', done));
    };
    // Listen for a controller's event, unless the controller was destroyed.
    const listen = (controller, name, callback) => controller[metadata] && controller[metadata].events.on(name, callback);
    // Evaluate an expression in the scope of `node` and hand its value to `apply`,
    // now and whenever one of the expression's bindings changes.
    const bind = (controller, node, [evaluate, bindingList], apply) => {
        const scope = getScope(node);
        const update = () => apply(evaluate(scope, controller), scope);
        for (const binding of bindingList) {
            const target = findBindingTarget(controller, scope, binding);
            // A name that is neither in scope nor on the controller but is a
            // global, such as Math or Date, means the global. Watching it on the
            // controller would define it there and shadow the global with
            // undefined.
            if (binding in target || !(binding in win)) {
                whenRemoved(controller, node, [
                    patchSetter(target, binding, update),
                    listen(controller, 'update', update),
                ]);
            }
        }
        update();
    };
    const findBindingTarget = (controller, scope, binding) => hasOwn(scope, binding)
        ? scope
        : hasOwn(scope, metadata)
            ? controller
            : findBindingTarget(controller, Obj.getPrototypeOf(scope), binding);

    const throwError = (message) => {
        const error = new Error(message);
        console.error(error);
        throw error;
    };

    // Global variables used during synchronous parsing.
    let expr = ''; // The expression to parse
    let index = 0; // Current index
    let char; // Character at the current index
    let bindings; // The names looked up in the roots
    // String literal escape codes that do not map to the same character.
    // Eg. "\z" maps to "z" - those don't need to be listed.
    const escapeCodes = {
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
    const numberPattern = /(?=\d|\.[\de])\d*\.?\d*(e[+-]?\d+)?(?![\w$.\x80-\uffff])/iy;
    const stringPattern = /(['"])(\\.|[^\\])*?\1/sy;
    // As in JavaScript, a digit makes it a conditional: `a?.5:1` is `a ? .5 : 1`.
    const optionalPattern = /\?\.(?!\d)/y;
    // Unary operators that take a single argument to the right of the operator
    const unaryOps = {
        '-': arg => roots => -arg(roots),
        '!': arg => roots => !arg(roots),
        '~': arg => roots => ~arg(roots),
        '+': arg => roots => +arg(roots),
        typeof: arg => roots => typeof arg(roots),
    };
    const nullish = (value, roots, right) => value == null ? right(roots) : value;
    // The result of these operators can be a function, but not a method:
    // `(a.b || c)()` has no context.
    const withoutContext = (roots, value) => {
        roots.c = undefined;
        return value;
    };
    const binaryOps = {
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
    const literals = {
        true: true,
        false: false,
        null: null,
        undefined: undefined,
    };
    // Parses an expression. Always returns a ValueProviderRoot, which is a tuple:
    // [function, Set<string>].  The function takes a list of objects that are
    // searched for root values and returns a value. The returned set lists the
    // bound properties that the function uses.
    const jsep = (exprToParse) => {
        // Assign to global variables
        expr = exprToParse;
        index = 0;
        bindings = newSet();
        let result = () => { };
        try {
            advance(0);
            if (char) {
                const parsed = gobbleExpression();
                if (char) {
                    throwJsepError();
                }
                result = parsed;
            }
        }
        catch (_ignore) {
            bindings = newSet();
        }
        return [(...roots) => result(roots), bindings];
    };
    // Move ahead in the expression, then past any whitespace.
    const advance = (n) => {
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
    const match = (pattern) => {
        pattern.lastIndex = index;
        return (pattern.exec(expr) || [''])[0];
    };
    const gobble = (pattern) => {
        const token = match(pattern);
        advance(token.length);
        return token;
    };
    const gobbleChar = (expected) => {
        if (char != expected) {
            throwJsepError();
        }
        advance(1);
    };
    const gobbleIdentifier = () => gobble(identifierPattern) || throwJsepError();
    const gobbleStringLiteral = () => gobble(stringPattern)
        .slice(1, -1)
        .replace(/\\(.)/gs, (_match, c) => escapeCodes[c] || c);
    // Look up a name in the roots, or else in the window.
    const rootProvider = (name) => {
        bindings.add(name);
        return roots => {
            for (const root of roots) {
                // "in" searches the object and its prototype chain
                if (name in root) {
                    return (roots.c = root)[name];
                }
            }
            return (roots.c = win)[name];
        };
    };
    // An expression is a binary expression, optionally followed by `? a : b`.
    const gobbleExpression = () => {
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
    const gobbleBinaryExpression = (precedence) => {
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
            left = combine(left, gobbleBinaryExpression(op == '**' ? opPrecedence - 1 : opPrecedence));
        }
    };
    // Find which key of the object is at the current position in expr, if any.
    // The keys must be sorted so longer keys are first. An operator made of
    // letters has to be the whole word.
    const findOperator = (operators) => {
        const word = match(identifierPattern);
        return Obj.keys(operators).find(op => (word ? word == op : expr.startsWith(op, index)));
    };
    const gobbleToken = () => {
        let node;
        const number = gobble(numberPattern);
        if (number) {
            return () => +number;
        }
        if (char == '(') {
            advance(1);
            node = gobbleExpression();
            gobbleChar(')');
        }
        else if (match(stringPattern)) {
            const str = gobbleStringLiteral();
            node = () => str;
        }
        else if (char == '[') {
            node = gobbleArguments(']');
        }
        else if (char == '{') {
            node = gobbleObjectLiteral();
        }
        else {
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
    const gobbleTokenProperty = (node) => {
        const steps = [];
        for (;;) {
            // `?.[` and `?.(` are handled below
            const optional = char == '?' && gobble(optionalPattern);
            if (optional) {
                steps.push(0);
            }
            if (char == '(') {
                const args = gobbleArguments(')');
                steps.push((value, roots) => withoutContext(roots, value.apply(roots.c, args(roots))));
            }
            else {
                let key;
                if (char == '[') {
                    advance(1);
                    key = gobbleExpression();
                    gobbleChar(']');
                }
                else if (optional || char == '.') {
                    // The name is right after "?."
                    optional || advance(1);
                    const identifier = gobbleIdentifier();
                    key = () => identifier;
                }
                else {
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
                    }
                    else if (value == null) {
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
    const gobbleList = (terminator, gobbleItem) => {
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
    const gobbleArguments = (terminator) => {
        const args = [];
        gobbleList(terminator, () => args.push(terminator == ']' && char == ',' ? () => { } : gobbleExpression()));
        return roots => args.map(arg => arg(roots));
    };
    const gobbleObjectLiteral = () => {
        const props = [];
        gobbleList('}', () => {
            const number = gobble(numberPattern);
            let name = () => +number;
            if (char == '[' && !number) {
                advance(1);
                name = gobbleExpression();
                gobbleChar(']');
            }
            else if (!number) {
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
            const obj = {};
            for (const [name, value] of props) {
                obj[name(roots)] = value(roots);
            }
            return obj;
        };
    };

    /**
     * Simplistic memoize for single-argument functions.
     */
    const memoize = (fn) => {
        const cache = new Map();
        return (arg) => cache.has(arg) ? cache.get(arg) : cache.set(arg, fn(arg)).get(arg);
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
    const parseText = (text, keepBoolean) => {
        // Alternates between literal text and expressions
        const chunks = text.split(/{{(.*?)}}/s);
        if (chunks.length < 2) {
            return null;
        }
        let binds = newSet();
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
    const parse = {
        attr: memoize((text) => parseText(text, true)), // Like .text() but can also return booleans
        js: memoize(jsep), // Parses JavaScript and returns any value
        text: memoize((text) => parseText(text)), // Returns string values
    };

    const attributeDirective = (controller, node, attrValue, attrName) => {
        const parsed = parse.attr(attrValue);
        if (parsed) {
            bind(controller, node, parsed, value => setAttribute(node, attrName, value));
        }
    };

    const modifierGuards = {
        // Actions
        stop: e => e.stopPropagation(),
        prevent: e => e.preventDefault(),
        // Targeting
        self: (e, node) => e.target !== node,
        // The target seen from the document is the host of a shadow root, so
        // look at the whole path.
        outside: (e, node) => e.composedPath().includes(node),
        // Key modifiers
        ctrl: e => !e.ctrlKey,
        shift: e => !e.shiftKey,
        alt: e => !e.altKey,
        meta: e => !e.metaKey,
        left: e => e.button != 0,
        middle: e => e.button != 1,
        right: e => e.button != 2,
        exact: (e, _node, modifierSet) => ['ctrl', 'shift', 'alt', 'meta'].some(m => e[`${m}Key`] && !modifierSet.has(m)),
    };
    // Any other modifier is the name or the code of a key.
    const keyGuard = (e, _node, _modifierSet, modifier) => {
        // Browsers dispatch key events without a key when they fill in a form.
        const key = e.key || '';
        const code = modifier.match(/^code-(\d+)$/);
        return code
            ? key != String.fromCodePoint(+code[1])
            : (key == ' ' ? 'space' : pascalToDash(key)) != modifier;
    };
    const eventDirective = (controller, node, attrValue, attrName) => {
        // Modifiers keep their dashes ("arrow-left"); only the event name is
        // converted, and the attribute's own spelling is listened for as well
        // so a dashed event from another library ("sl-change") can be heard.
        const [rawName, ...modifiers] = attrName.slice(1).split('.');
        const eventName = dashToCamel(rawName);
        const scope = Obj.create(getScope(node));
        const parsed = parse.js(attrValue);
        const options = {};
        const modifierSet = newSet(modifiers);
        let eventTarget = node;
        for (const item of ['passive', 'capture']) {
            if (modifierSet.delete(item)) {
                options[item] = true;
            }
        }
        // Not an option for the browser, which would remove the listener after an
        // event that another modifier rejects.
        const once = modifierSet.delete('once');
        if (modifierSet.delete('window')) {
            eventTarget = win;
        }
        // Do not delete 'outside' because the modifierGuards handles it
        // during event processing.
        //
        // Be careful with this logic. We are intentionally removing 'document' if
        // it exists in the set, but preserving 'outside'.
        if (modifierSet.delete('document') || modifierSet.has('outside')) {
            eventTarget = doc;
        }
        const listener = (event) => {
            for (const modifier of modifierSet) {
                const guard = modifierGuards[modifier] || keyGuard;
                if (guard(event, node, modifierSet, modifier)) {
                    return;
                }
            }
            once && remove();
            scope.$event = event;
            parsed[0](scope, controller);
        };
        const names = newSet([eventName, rawName]);
        const remove = () => {
            for (const name of names) {
                eventTarget.removeEventListener(name, listener, options);
            }
        };
        for (const name of names) {
            eventTarget.addEventListener(name, listener, options);
        }
        // A listener on the window or document would otherwise outlive the
        // element, and keep firing for it, forever.
        whenRemoved(controller, node, [remove]);
        setAttribute(node, attrName);
    };

    const hashClassDirective = (controller, node, attrValue, attrName) => {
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

    const change = (controller, propertyName, newValue) => {
        // Only allow the change if the controller is still active
        if (controller && controller[metadata]) {
            const oldValue = controller[propertyName];
            if (oldValue !== newValue) {
                controller[propertyName] = newValue;
                lifecycle(controller, 'change', propertyName, oldValue, newValue);
            }
        }
    };

    const hashRefDirective = (controller, node, attrValue, attrName) => {
        const prop = dashToCamel(attrValue);
        change(controller, prop, node);
        setAttribute(node, attrName);
    };

    const propertyDirective = (controller, node, attrValue, attrName) => {
        const prop = dashToCamel(attrName.slice(1));
        bind(controller, node, parse.js(attrValue), value => {
            node[prop] = value;
        });
        setAttribute(node, attrName);
    };

    const starForDirective = (controller, anchor, source, attrValue) => {
        let keyName = 'key';
        let valueName = 'value';
        let trackValue;
        // [key,] value of iterable [track expression]
        const matches = attrValue.match(/^\s*(?:(?:(\S+)\s*,\s*)?(\S+)\s+of\s+)?(.+?)(?:\s+track\s+(.+?))?\s*$/);
        if (matches) {
            keyName = matches[1] || keyName;
            valueName = matches[2] || valueName;
            attrValue = matches[3];
            trackValue = matches[4];
        }
        // What identifies an item: the track expression, evaluated with the
        // loop variables in scope, or else the iteration key.
        const track = trackValue && parse.js(trackValue);
        let activeNodes = new Map();
        bind(controller, anchor, parse.js(attrValue), (iterable, anchorScope) => {
            let oldNodes = activeNodes;
            activeNodes = new Map();
            let lastNode = anchor;
            for (const [key, value] of entries(iterable)) {
                const id = track
                    ? track[0]({ [keyName]: key, [valueName]: value }, anchorScope, controller)
                    : key;
                let copy = oldNodes.get(id);
                oldNodes.delete(id);
                if (copy) {
                    // Keep the node, and with it whatever state it holds. Update
                    // the scope, which triggers its bindings, and move it only
                    // if it is out of place.
                    const scope = getScope(copy);
                    scope[keyName] = key;
                    scope[valueName] = value;
                    if (copy !== lastNode.nextSibling) {
                        lastNode.after(copy);
                    }
                }
                else {
                    // Create a new node and set its scope
                    copy = cloneNode(source);
                    const scope = childScope(anchorScope, copy);
                    scope[keyName] = key;
                    scope[valueName] = value;
                    link(controller, copy);
                    lastNode.after(copy);
                }
                lastNode = copy;
                // A second item with the same id gets one of its own, so its node
                // is still removed later.
                activeNodes.set(activeNodes.has(id) ? copy : id, copy);
            }
            // Clean up any remaining nodes. It's faster to call `unlink()` once,
            // so collect all nodes into a document fragment and flag that fragment
            // for unlinking. The act of moving the nodes into the fragment will
            // remove them from the DOM.
            const fragment = createDocumentFragment();
            for (const old of oldNodes.values()) {
                fragment.appendChild(old);
            }
            unlink(controller, fragment);
        });
    };

    const starIfDirective = (controller, anchor, source, attrValue) => {
        let activeNode = null;
        bind(controller, anchor, parse.js(attrValue), (value, scope) => {
            if (value) {
                if (!activeNode) {
                    // Add
                    activeNode = cloneNode(source);
                    childScope(scope, activeNode);
                    link(controller, activeNode);
                    anchor.after(activeNode);
                }
            }
            else {
                if (activeNode) {
                    // Remove
                    unlink(controller, activeNode);
                    activeNode.remove();
                    activeNode = null;
                }
            }
        });
    };

    const starRepeatDirective = (controller, anchor, source, attrValue) => {
        let scopeName = 'index';
        const matches = attrValue.match(/^(.*\S+)\s+as\s+(\S+)$/);
        if (matches) {
            attrValue = matches[1];
            scopeName = matches[2];
        }
        let activeNodes = [];
        bind(controller, anchor, parse.js(attrValue), (desired, anchorScope) => {
            // Anything that is not a positive number counts as 0
            desired > 0 || (desired = 0);
            while (activeNodes.length > desired) {
                const target = activeNodes.pop();
                unlink(controller, target);
                target.remove();
            }
            let lastIndex = activeNodes.length;
            let lastNode = activeNodes[activeNodes.length - 1] || anchor;
            while (activeNodes.length < desired) {
                let copy = cloneNode(source);
                const scope = childScope(anchorScope, copy);
                scope[scopeName] = lastIndex++;
                link(controller, copy);
                activeNodes.push(copy);
                lastNode.after(copy);
                lastNode = copy;
            }
        });
    };

    const structuralDirectives = {
        '*for': starForDirective,
        '*if': starIfDirective,
        '*repeat': starRepeatDirective,
    };
    const generalDirectives = {
        '': attributeDirective,
        '@': eventDirective,
        '#class': hashClassDirective,
        '#ref': hashRefDirective,
        '.': propertyDirective,
    };
    const addDirective = (name, directive) => (name[0] == '*'
        ? structuralDirectives
        : generalDirectives)[name] = directive;

    const linkElementNode = (controller, currentNode) => {
        for (const attr of [...currentNode.attributes]) {
            const attrName = attr.name;
            // Structural directives (those starting with '*') are applied
            // earlier and have been removed by this point.
            const applyDirective = generalDirectives[attrName] ||
                generalDirectives[attrName[0]] ||
                generalDirectives[''];
            applyDirective && applyDirective(controller, currentNode, attr.value, attrName);
        }
    };

    // Returns nothing when the element has no structural directive, 1 when it had
    // one, and 2 when it had one and was the last node to walk.
    const linkStructuralDirective = (controller, treeWalker, currentNode) => {
        let name;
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
            const value = getAttribute(currentNode, name);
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
            structuralDirectives[name](controller, anchor, currentNode, value, name);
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

    const linkTextNode = (controller, currentNode) => {
        const parsed = parse.text(currentNode.textContent || '');
        if (parsed) {
            bind(controller, currentNode, parsed, value => {
                currentNode.nodeValue = value;
            });
        }
    };

    /**
     * Link unattached nodes by first putting them into a fragment, then linking
     * them to the controller and child scopes. The DOM structure will change. When
     * everything is done, the node is ready to be appended into the live document.
     *
     * Use this function when a node is not yet attached to the document.
     */
    const link = (controller, node) => {
        const fragment = createDocumentFragment();
        fragment.append(node);
        linkNodes(controller, fragment);
    };
    /**
     * Link elements and nodes to functions and the controller.
     *
     * The resulting "resultQueue"'s first element is based on processQueue's
     * first element. The second element for each item is the altered node,
     * comment anchor, or similar. No action is taken here to append to the
     * parent or insert after the previous sibling.
     *
     * Only use this function when the node is attached to a parent, such as the
     * document, a fragment, or template.
     */
    const linkNodes = (controller, root) => {
        const treeWalker = createTreeWalker(root, 0x85);
        let currentNode;
        while (currentNode = treeWalker.nextNode()) {
            if (isTemplate(currentNode)) {
                // Recurse into the template
                linkNodes(controller, currentNode.content);
            }
            const type = currentNode.nodeType;
            // Node.TEXT_NODE === 3
            if (type == 3) {
                linkTextNode(controller, currentNode);
            }
            else if (type == 1) {
                const linked = linkStructuralDirective(controller, treeWalker, currentNode);
                // 2 means the directive's element was the last node in this root.
                if (linked == 2) {
                    return;
                }
                linked || linkElementNode(controller, currentNode);
            }
        }
    };
    /**
     * Issue an unlink event on the controller.
     */
    const unlink = (controller, root) => {
        lifecycle(controller, 'unlink', root);
    };

    // The observer of a root and the checks to run when nodes are added to it.
    const rootObservers = shorthandWeakMap();
    const DOMContentLoaded = 'DOMContentLoaded';
    // When web components are added dynamically, they are automatically ready.
    // However, when they are added during initial HTML load, the web component's
    // child elements may not be added or may be added in phases. This function
    // waits and determines when the child nodes are ready.
    //
    // Elements using a shadow DOM are always considered ready because they don't
    // need or can't really access projected content from slots.
    const whenParsed = (element, root, callback) => {
        const ownerDocument = element.ownerDocument;
        const isReady = () => {
            let node = element;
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
        if (root != element ||
            ownerDocument.readyState != 'loading' ||
            isReady()) {
            // queueMicrotask isn't supported widely enough yet.
            Promise.resolve().then(callback);
        }
        else {
            // Watch for node changes anywhere in the root. When the document
            // loads, the element is ready no matter what.
            const mutationRoot = element.getRootNode();
            let info = rootObservers(mutationRoot);
            if (!info) {
                const checks = newSet();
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
            const check = (loaded) => {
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

    /**
     * Set up config and define a custom element.
     */
    // Decorator to wire a class as a custom component
    const Component = (tag, config) => (target) => {
        component(tag, config, target);
        // Returns void
    };
    const component = (tag, configInitial, constructor) => {
        const cssClassName = `fudgel_${tag}`;
        const style = scopeStyle(configInitial.style || '', tag, cssClassName, configInitial.useShadow);
        constructor = constructor || class {
        };
        const template = createTemplate(configInitial.template);
        const updateClasses = (templateNode) => {
            const treeWalker = createTreeWalker(templateNode.content, 0x01);
            let currentNode;
            while ((currentNode = treeWalker.nextNode())) {
                if (isTemplate(currentNode)) {
                    updateClasses(currentNode);
                }
                // Append to the text rather than use classList, which would
                // drop repeated tokens and collapse whitespace inside any
                // {{ }} expressions the attribute holds.
                const classes = getAttribute(currentNode, 'class');
                setAttribute(currentNode, 'class', classes ? classes + ' ' + cssClassName : cssClassName);
            }
        };
        updateClasses(template);
        // Property names, whichever way they were written.
        const names = (list) => newSet([...(list || [])].map(dashToCamel));
        const config = {
            ...configInitial,
            attr: names(configInitial.attr),
            cssClassName,
            prop: names(configInitial.prop),
            style,
            tag,
            template: template.innerHTML,
        };
        let adopted;
        class CustomElement extends HTMLElement {
            attributeChangedCallback(attributeName, _oldValue, newValue) {
                change(this[metadata], dashToCamel(attributeName), newValue);
            }
            connectedCallback() {
                // The root is the element where our template content will be placed.
                const root = config.useShadow
                    ? this.shadowRoot || this.attachShadow({ mode: 'open' })
                    : this;
                // Create the controller and set up links between element and controller
                const controllerMetadata = {
                    ...config,
                    events: new Emitter(),
                    host: this,
                    root,
                    tagName: tag,
                };
                const controller = new constructor(controllerMetadata);
                this[metadata] = controller;
                controller[metadata] = controllerMetadata;
                allControllers.add(controller);
                // Set the class on the host element. Child elements will have
                // it set through the preprocessed template string.
                toggleClass(this, cssClassName, true);
                // Set up bindings before adding child nodes
                for (const propertyName of config.attr) {
                    const attributeName = camelToDash(propertyName);
                    // Set the initial value. An absent attribute leaves the
                    // controller's own default alone; later changes, including
                    // a removal (which sets null), arrive at
                    // attributeChangedCallback.
                    const initial = getAttribute(this, attributeName);
                    if (initial !== null) {
                        change(controller, propertyName, initial);
                    }
                    // When the internal property changes, update the attribute:
                    // a string is set, true becomes an empty string, and false,
                    // null and undefined remove it.
                    patchSetter(controller, propertyName, (newValue) => {
                        if ((isString(newValue) ||
                            newValue == null ||
                            newValue === !!newValue) &&
                            controller[metadata]) {
                            setAttribute(this, attributeName, newValue);
                        }
                    });
                }
                for (const propertyName of config.prop) {
                    if (hasOwn(this, propertyName)) {
                        change(controller, propertyName, this[propertyName]);
                    }
                    // When element changes, update controller
                    patchSetter(this, propertyName, (newValue) => change(controller, propertyName, newValue));
                    // When controller changes, update element
                    patchSetter(controller, propertyName, (newValue) => (this[propertyName] = newValue));
                    // Assign the property back to the element in case it was
                    // listed as both a property and an attribute.
                    this[propertyName] = controller[propertyName];
                }
                // Initialize before adding child nodes
                lifecycle(controller, 'init');
                whenParsed(this, root, () => {
                    // Verify that the controller is still bound to an element. Avoids
                    // a race condition where an element is added but not "parsed"
                    // immediately, then removed before this callback can fire.
                    if (controller[metadata]) {
                        lifecycle(controller, 'parse');
                        // Create initial child elements from the template. This creates them
                        // and adds them to the DOM, so do not use `link()`.
                        const template = createTemplate(config.template);
                        linkNodes(controller, template.content);
                        // Remove all existing content when not using a shadow DOM to simulate
                        // the same behavior shown when using a shadow DOM.
                        root.innerHTML = '';
                        // With a shadow DOM, append styling within the element.
                        // Add styling to either the parent document or the parent shadow root.
                        const styleParent = root.getRootNode();
                        if (config.style &&
                            !styleParent.querySelector('style.' + cssClassName)) {
                            const s = createElement('style');
                            toggleClass(s, cssClassName, true);
                            s.prepend(config.style);
                            (styleParent.body || styleParent).prepend(s);
                            // A Content-Security-Policy without inline styles
                            // leaves the element without a sheet. A constructed
                            // one is allowed.
                            if (!s.sheet) {
                                adopted = adopted || constructSheet(config.style);
                                styleParent.adoptedStyleSheets = [
                                    ...newSet([
                                        ...styleParent.adoptedStyleSheets,
                                        adopted,
                                    ]),
                                ];
                            }
                        }
                        // Finally, add the processed nodes
                        root.append(template.content);
                        lifecycle(controller, 'viewInit');
                    }
                });
            }
            disconnectedCallback() {
                const controller = this[metadata];
                // Absent when the controller's constructor threw.
                if (controller) {
                    lifecycle(controller, 'destroy');
                    // Remove the controller from the global list
                    allControllers.delete(controller);
                    // Remove setters on the element and the controller. Something
                    // may still hold the controller, such as a pending request,
                    // and it must not write to an element that was moved and has
                    // a new controller by now.
                    removeSetters(this);
                    removeSetters(controller);
                    // Remove the controller's metadata
                    delete controller[metadata];
                    // Remove the link to the controller
                    delete this[metadata];
                }
            }
        }
        // iOS 15 Safari doesn't support static initialization blocks.
        // Using this line inside the class
        //     static observedAttributes = [...config.attr].map(camelToDash);
        // Produces this line after transpilation
        //     static { this.observedAttributes = [...config.attr].map(camelToDash); }
        // And that produces the errors (only one of the following)
        //     SyntaxError: Unexpected token '{'
        //     Unhandled Promise Rejection: SyntaxError: Unexpected token '{'
        // This can change once CanIUse shows better support for static
        // initialization blocks. Currently (Feb 2026) it blocks 0.88% of global
        // users.  https://caniuse.com/mdn-javascript_classes_static_initialization_blocks
        CustomElement.observedAttributes = [...config.attr].map(camelToDash);
        const componentInfo = [
            CustomElement,
            constructor,
            config,
        ];
        events.emit('component', ...componentInfo);
        // A name that is already defined is skipped, so the same library can be
        // loaded twice. Anything else define() rejects, such as a name without
        // a hyphen, throws here rather than leaving an element that silently
        // never upgrades.
        if (!customElements.get(tag)) {
            customElements.define(tag, CustomElement);
            allComponents.add(componentInfo);
        }
        return CustomElement;
    };
    const scopeStyleRule = (rule, tagForScope, className, useShadow) => {
        // Only a style rule has a selector.
        const original = rule.selectorText;
        if (original) {
            // Split on the commas between selectors, not the ones inside :is(),
            // :not() or an attribute value, then scope each selector.
            const scoped = original
                .match(/(?:\([^)]*\)|\[[^\]]*\]|[^,])+/g)
                .map(selector => {
                // A pseudo-element must stay last, so the scoping class goes
                // before it. (The browser has already serialized the legacy
                // :before as ::before.)
                const [, base, pseudo = ''] = selector
                    .trim()
                    .match(/^(.*?)(::[\w-]+(?:\([^)]*\))?)?$/);
                // :host, :host(X) or :host-context(X), and whatever follows
                const [, context, arg = '', rest] = base.match(/^:host(-context)?(?:\(([^)]*)\))?(.*)$/) || [];
                const addSuffix = (x) => `${x}.${className}${pseudo}`;
                if (rest == undefined) {
                    // No host form: the element and its own descendants.
                    return useShadow
                        ? addSuffix(base)
                        : `${tagForScope} ${addSuffix(base)}`;
                }
                if (useShadow) {
                    // The shadow root scopes the host itself; a descendant
                    // still needs the class so a nested light DOM component
                    // is not styled too.
                    return rest.trim() ? addSuffix(base) : base + pseudo;
                }
                // A descendant of the host gets the class too, as in the
                // shadow DOM, so a nested component is not styled by accident.
                return ((context ? `${arg} ${tagForScope}` : tagForScope + arg) +
                    (rest.trim() ? addSuffix(rest) : pseudo));
            })
                .join(',');
            rule.selectorText = scoped;
            // The browser ignores a selector it cannot parse, which would leave
            // the rule exactly as written and applying to the whole page.
            if (scoped != original && rule.selectorText == original) {
                console.error(`Unable to scope selector: ${scoped}`);
            }
            tagForScope = ''; // Don't need to scope children selectors
        }
        for (const childRule of rule.cssRules || []) {
            scopeStyleRule(childRule, tagForScope, className, useShadow);
        }
        return rule.cssText;
    };
    // Exported for easier testing
    const scopeStyle = (style, tag, className, useShadow) => [...sandboxStyleRules(style)]
        .map(rule => scopeStyleRule(rule, tag, className, useShadow))
        .join('');

    const registered = new Map();
    const circular = [];
    const di = (Key) => {
        if (circular.includes(Key)) {
            const chain = [...circular, Key]
                .map(Key => `${Key.name}`)
                .join(' -> ');
            circular.length = 0;
            throwError(`Circular dependency: ${chain}`);
        }
        circular.push(Key);
        // A constructor that throws must not leave its class on the stack, or
        // every later request for it would look like a cycle.
        try {
            return (registered.get(Key) ||
                registered.set(Key, new Key()).get(Key));
        }
        finally {
            circular.pop();
        }
    };
    const diOverride = (Key, value) => {
        registered.set(Key, value);
    };

    // Extending a global that does not exist would throw while the module is
    // still being evaluated, which is the one thing a Node import must survive.
    const HTMLElementBase = (win.HTMLElement || Object);
    // Every connected router, in connection order: an outer router before the
    // inner one it created.
    const routers = /*@__PURE__*/ newSet();
    let installed;
    // Route every router against the current location. A snapshot is walked
    // because an outer router activating a route can connect an inner router,
    // which routes itself as it connects.
    const routeAll = () => {
        for (const router of [...routers]) {
            // An outer router may have just removed this one.
            routers.has(router) && router._route();
        }
    };
    const clickedLink = (e) => {
        const link = e
            .composedPath()
            .find((n) => n.tagName == 'A');
        // Leave to the browser: anything already handled, a click meant to open
        // a new tab or window (modifier keys, another button, a target), a
        // download, a link marked external, another origin, and a fragment on
        // the current page, which needs the browser to scroll.
        if (link &&
            !e.defaultPrevented &&
            !e.button &&
            !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) &&
            (!link.target || link.target == '_self') &&
            !link.hasAttribute('download') &&
            !/\bexternal\b/.test(link.rel) &&
            link.href &&
            link.origin == win.location.origin &&
            !link.href.startsWith('blob:') &&
            !(link.hash &&
                link.pathname == win.location.pathname &&
                link.search == win.location.search)) {
            e.preventDefault();
            win.history.pushState(null, '', link.pathname + link.search + link.hash);
        }
    };
    // The history patch and the two listeners are installed once for the page,
    // not once per router. Per-router patches restored their originals in
    // disconnection order, which is parent first, so tearing down nested
    // routers left a dead router's wrapper on history.pushState.
    const install = () => {
        win.addEventListener('popstate', routeAll);
        doc.body.addEventListener('click', clickedLink);
        for (const method of ['pushState', 'replaceState']) {
            const original = win.history[method];
            win.history[method] = function (...args) {
                original.apply(this, args);
                routeAll();
            };
        }
    };
    class RouterComponent extends HTMLElementBase {
        constructor() {
            super();
            this._fragment = createDocumentFragment();
            this._lastMatched = [];
            // The elements that define the routes, in order. Public for tooling.
            this.routes = [];
            const firstChild = this.children[0];
            if (isTemplate(firstChild)) {
                // Use the children within the template
                this.routes = [
                    ...firstChild.content.children,
                ];
            }
            else {
                // Use direct children and move elements to a document fragment
                this.routes = [...this.children];
                this._fragment.append(...this.routes);
            }
        }
        connectedCallback() {
            if (!installed) {
                installed = true;
                install();
            }
            routers.add(this);
            this._route();
        }
        disconnectedCallback() {
            routers.delete(this);
        }
        go(url) {
            win.history.pushState(null, '', url);
        }
        _activate(matchedRoute) {
            let append = false;
            if (matchedRoute.e !== this._lastMatched[0]) {
                const title = getAttribute(matchedRoute.e, 'title');
                const component = getAttribute(matchedRoute.e, 'component');
                this.innerHTML = '';
                if (title) {
                    doc.title = title;
                }
                this._lastMatched = [
                    matchedRoute.e,
                    component
                        ? createElement(component)
                        : cloneNode(matchedRoute.e),
                ];
                append = true;
            }
            const e = this._lastMatched[1];
            // Careful - iterating over an array of entries
            for (const [key, value] of matchedRoute.g) {
                setAttribute(e, camelToDash(key), value);
            }
            const params = new URLSearchParams(win.location.search);
            for (const key of matchedRoute.q) {
                // get() returns null when the parameter is absent, and
                // setAttribute would then remove that attribute.
                setAttribute(e, camelToDash(key), params.get(key));
            }
            if (append) {
                this.append(e);
            }
        }
        _match(url) {
            for (const routeElement of this.routes) {
                const query = getAttribute(routeElement, 'query');
                const path = getAttribute(routeElement, 'path') || '**';
                const regexp = routeElement.hasAttribute('regexp')
                    ? path
                    : path
                        .replace(/\*+/g, match => match.length > 1 ? '.*' : '[^/]*')
                        .replace(/:[^:\/]+/g, match => `(?<${match.slice(1)}>[^/]+)`);
                const match = url.match(`^${regexp}(/.*)?$`);
                if (match) {
                    return {
                        e: routeElement,
                        g: entries(match.groups),
                        q: query ? query.split(',') : [],
                    };
                }
            }
            // Returning undefined is falsy
        }
        // Routes match on the path alone. A query string and a fragment both
        // select something *within* a route rather than changing which route
        // matched, so `/orders?status=open` is the orders route. The path is
        // read back from the browser after every change, so a relative URL or
        // a replaceState() with no URL at all is resolved the way the browser
        // resolved it.
        _route() {
            const path = win.location.pathname;
            const matchedRoute = this._match(path);
            if (matchedRoute) {
                this._activate(matchedRoute);
            }
            emit(doc.body, 'routeChange', path);
        }
    }
    const defineRouterComponent = (name = 'router-outlet') => {
        customElements.define(name, RouterComponent);
    };

    /* Slot-like component to enable slots in light DOM.
     *
     * Usage:
     *
     * <outer-element> <!-- a custom element; either shadow or light DOM -->
     *     <inner-element> <!-- another custom element; this one uses light DOM -->
     *         <div slot="title">
     *             <!-- named slot content -->
     *             Title
     *         </div>
     *         <!-- default slot content -->
     *         Other content
     *     </inner-element>
     * </outer-element>
     *
     * The inner element has a template similar to this and correctly uses these
     * slot-like components:
     *
     * <h1><slot-like name="title"></slot-like></h1>
     * <slot-like></slot-lik>
     *
     * The resulting DOM will be:
     *
     * <outer-element>
     *     <inner-element>
     *         <h1><slot-like name="title"><div slot="title">
     *             <!-- named slot content -->
     *             Title
     *         </div></slot-like></h1> <!-- named slot content -->
     *         <slot-like><div>
     *             <!-- default slot content -->
     *             Other content
     *         </div></slot-like>
     *     </inner-element>
     * </outer-element>
     */
    const metadataElementSlotContent = shorthandWeakMap();
    const getFragment = (slotInfo, name) => slotInfo.n[name] || (slotInfo.n[name] = createDocumentFragment());
    // Given an element, find its parent element. The parent element may be outside
    // of a shadow root.
    const getParent = (element) => element.parentElement ||
        (element.getRootNode() || {}).host;
    const needsSlotPolyfill = /*@__PURE__*/ newSet();
    const defineSlotComponent = (name = 'slot-like') => {
        class SlotComponent extends HTMLElement {
            constructor() {
                super();
                // Find the parent custom element that is using this component.
                // The parent must not change even if this element is later relocated
                // elsewhere (eg. deeper via content projection into content
                // projection) in the DOM.
                let parent = getParent(this);
                while (parent &&
                    !(this._slotInfo = metadataElementSlotContent(parent))) {
                    parent = getParent(parent);
                }
            }
            attributeChangedCallback(_name, oldValue, newValue) {
                const slotInfo = this._slotInfo;
                // The initial attribute is reported before the element is
                // connected, which is when content is added.
                if (slotInfo && this._eventRemover && oldValue !== newValue) {
                    this._removeContent(slotInfo, oldValue || '');
                    this._addContent(slotInfo);
                }
            }
            connectedCallback() {
                const slotInfo = this._slotInfo;
                if (slotInfo) {
                    // Set the scope of this element to be a child of the outer
                    // element's scope.
                    childScope(slotInfo.s, this);
                    this._addContent(slotInfo);
                }
            }
            disconnectedCallback() {
                if (this._slotInfo) {
                    this._removeContent(this._slotInfo, getAttribute(this, 'name') || '');
                }
            }
            _addContent(slotInfo) {
                const name = getAttribute(this, 'name') || '';
                const content = getFragment(slotInfo, name);
                if (!this._fallback) {
                    this._fallback = createDocumentFragment();
                    this._fallback.append(...this.childNodes);
                }
                // Any node counts, even a comment. Structural directives leave
                // one in place of an element that may appear later.
                this.append((this._source = content.firstChild ? content : this._fallback));
                this._eventRemover = slotInfo.e.on(name, () => {
                    this._removeContent(slotInfo, name);
                    this._addContent(slotInfo);
                });
            }
            _removeContent(slotInfo, oldName) {
                this._eventRemover();
                this._source.append(...this.childNodes);
                slotInfo.e.emit(oldName);
            }
        }
        SlotComponent.observedAttributes = ['name'];
        customElements.define(name, SlotComponent);
        events.on('init', controller => {
            if (needsSlotPolyfill.has(controller.constructor)) {
                const { root: controllerRoot, host: controllerHost, events: controllerEvents, } = controller[metadata];
                controllerEvents.on('parse', () => {
                    // When the controller is destroyed, give the original content
                    // back to the element. These are the same nodes, so what the
                    // outer element bound to them keeps working after a move.
                    controllerEvents.on('destroy', () => {
                        for (const slot of controllerRoot.querySelectorAll(name)) {
                            // The browser calls this too, but only later.
                            if (slot._slotInfo == slotInfo) {
                                slot.disconnectedCallback();
                            }
                        }
                        controllerRoot.innerHTML = '';
                        controllerRoot.append(...Obj.values(slotInfo.n));
                    });
                    // Track information necessary for the slot-like custom element
                    const slotInfo = metadataElementSlotContent(controllerRoot, {
                        // Event emitter
                        e: new Emitter(),
                        // Slots - named ones are set as additional properties. Unnamed
                        // slot content is combined into the '' fragment.
                        n: {
                            '': createDocumentFragment(),
                        },
                        // Scope for the <slot-like> element.
                        s: getScope(getParent(controllerHost)),
                    });
                    // Grab all content for named slots
                    for (const child of [
                        ...controllerRoot.querySelectorAll('[slot]'),
                    ]) {
                        getFragment(slotInfo, getAttribute(child, 'slot') || '').append(child);
                    }
                    // Now collect everything else and add it to the default slot
                    for (const child of [...controllerRoot.childNodes]) {
                        slotInfo.n[''].append(child);
                    }
                });
            }
        });
        // Rewrite templates for custom elements that use slots in light DOM.
        const rewrite = (_baseClass, controllerConstructor, config) => {
            if (!config.useShadow) {
                let rewrittenSlotElement = false;
                let foundSlotLikeElement = false;
                const template = createTemplate(config.template);
                const treeWalker = createTreeWalker(template.content, 0x01);
                let currentNode;
                while ((currentNode = treeWalker.nextNode())) {
                    // Change DOM elements in the template from <slot> to the
                    // <slot-like>
                    if (currentNode.nodeName == 'SLOT') {
                        rewrittenSlotElement = true;
                        const slotLike = createElement(name);
                        for (const attr of currentNode.attributes) {
                            setAttribute(slotLike, attr.name, attr.value);
                        }
                        treeWalker.previousNode();
                        slotLike.append(...currentNode.childNodes);
                        currentNode.replaceWith(slotLike);
                    }
                    else if (currentNode.nodeName == name.toUpperCase()) {
                        foundSlotLikeElement = true;
                    }
                }
                if (rewrittenSlotElement) {
                    config.template = template.innerHTML;
                }
                if (rewrittenSlotElement || foundSlotLikeElement) {
                    needsSlotPolyfill.add(controllerConstructor);
                }
            }
        };
        for (const info of allComponents) {
            rewrite(...info);
        }
        events.on('component', rewrite);
    };

    const css = (strings, ...values) => String.raw({ raw: strings }, ...values);
    const html = css;

    exports.Component = Component;
    exports.Emitter = Emitter;
    exports.RouterComponent = RouterComponent;
    exports.addDirective = addDirective;
    exports.allComponents = allComponents;
    exports.camelToDash = camelToDash;
    exports.component = component;
    exports.css = css;
    exports.dashToCamel = dashToCamel;
    exports.defineRouterComponent = defineRouterComponent;
    exports.defineSlotComponent = defineSlotComponent;
    exports.di = di;
    exports.diOverride = diOverride;
    exports.emit = emit;
    exports.events = events;
    exports.generalDirectives = generalDirectives;
    exports.getAttribute = getAttribute;
    exports.getScope = getScope;
    exports.html = html;
    exports.lifecycle = lifecycle;
    exports.link = link;
    exports.linkNodes = linkNodes;
    exports.metadata = metadata;
    exports.parse = parse;
    exports.setAttribute = setAttribute;
    exports.structuralDirectives = structuralDirectives;
    exports.unlink = unlink;
    exports.update = update;

}));
