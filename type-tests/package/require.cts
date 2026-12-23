// The same from CommonJS.
import fudgel = require('fudgel');

const element: CustomElementConstructor = fudgel.component('x-y', { template: '' });
export const host = (controller: fudgel.Controller): HTMLElement | undefined =>
    controller[fudgel.metadata]?.host;
export { element };
