// A controller can outlive its element: a pending request or timer still
// holds it. It must not reach the element, which may have been moved and
// have a new controller.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { component, metadata, update } from '../../src/fudgel.js';
import { $, mount, tick } from '../support/dom.js';

const onChange = vi.fn();

component(
    'moved-element',
    { template: '{{value}}', prop: ['value'], attr: ['label'] },
    class {
        value = 1;
        label = 'first';
        onChange = onChange;
    }
);

describe('a controller whose element was removed', () => {
    let element: any;
    let old: any;

    beforeEach(async () => {
        await mount('<moved-element></moved-element><div id="other"></div>');
        element = $('moved-element');
        old = element[metadata];
        $('#other')!.append(element);
        await tick();
    });

    it('does not write to the element or its new controller', () => {
        expect(element[metadata]).not.toBe(old);
        old.value = 99;
        old.label = 'stale';
        expect(element.value).toBe(1);
        expect(element[metadata].value).toBe(1);
        expect(element.getAttribute('label')).toBe(null);
        expect(element.textContent).toBe('1');
    });

    it('is ignored by update()', () => {
        onChange.mockClear();
        update(old);
        expect(onChange).not.toHaveBeenCalled();
        update(element[metadata]);
        expect(onChange).toHaveBeenCalledTimes(2);
    });

    it('leaves the new controller connected to the element', () => {
        element.value = 5;
        expect(element[metadata].value).toBe(5);
        element[metadata].value = 6;
        expect(element.value).toBe(6);
        expect(element.textContent).toBe('6');
    });
});
