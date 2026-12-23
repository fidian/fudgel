// The package by its own name, resolved through "exports" in package.json.
import { component, metadata, type Controller } from 'fudgel';
import 'fudgel/dev';

const element: CustomElementConstructor = component('x-y', { template: '' });
export const host = (controller: Controller): HTMLElement | undefined =>
    controller[metadata]?.host;
export default element;
