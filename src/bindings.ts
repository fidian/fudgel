import { Controller } from './controller-types.js';
import { EmitterCallback } from './emitter.js';
import { ValueProviderRoot } from './jsep.js';
import { getScope, Scope } from './scope.js';
import { Obj, hasOwn } from './util.js';
import { win } from './elements.js';
import { patchSetter } from './setter.js';
import { metadata } from './symbols.js';

// Run every cleanup once, when a directive removes `node` or the controller is
// destroyed, and drop the listeners that were waiting for that moment.
export const whenRemoved = (
    controller: Controller,
    node: Node,
    cleanups: (VoidFunction | undefined)[]
) => {
    const done = () => {
        for (const cleanup of cleanups) {
            cleanup && cleanup();
        }
    };
    cleanups.push(
        listen(controller, 'unlink', (removedNode: Node) => {
            if (removedNode.contains(node)) {
                done();
            }
        }),
        listen(controller, 'destroy', done)
    );
};

// Listen for a controller's event, unless the controller was destroyed.
const listen = (
    controller: Controller,
    name: string,
    callback: EmitterCallback
) => controller[metadata] && controller[metadata].events.on(name, callback);

// Evaluate an expression in the scope of `node` and hand its value to `apply`,
// now and whenever one of the expression's bindings changes.
export const bind = (
    controller: Controller,
    node: Node,
    [evaluate, bindingList]: ValueProviderRoot,
    apply: (value: any, scope: Scope) => void
) => {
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

const findBindingTarget = (
    controller: Controller,
    scope: object,
    binding: string
): object =>
    hasOwn(scope, binding)
        ? scope
        : hasOwn(scope, metadata)
          ? controller
          : findBindingTarget(controller, Obj.getPrototypeOf(scope), binding);
