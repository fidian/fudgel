import { describe, expect, it } from 'vitest';
import { component, defineSlotComponent, html, metadata } from '../../src/fudgel.js';
import { $, collectErrors, mount } from '../support/dom.js';

// Not the default name, and some templates below use it directly.
defineSlotComponent('my-slot');

component('named-slots', {
    template: html`<h1><my-slot name="title"></my-slot></h1><p><my-slot></my-slot></p>`,
});

component('rewritten-slots', {
    template: html`<h1><slot name="title"></slot></h1><p><slot></slot></p>`,
});

component(
    'renamed-slot',
    { template: html`<h1><slot name="{{name}}"></slot></h1>` },
    class {
        name: string | null = null;
    }
);

describe('slot-like elements', () => {
    for (const tag of ['named-slots', 'rewritten-slots']) {
        it(`project named and default content without errors in ${tag}`, async () => {
            const errors = await collectErrors(() =>
                mount(`<${tag}><b slot="title">Title</b>rest</${tag}>`)
            );
            expect(errors).toEqual([]);
            expect($('h1')!.textContent).toBe('Title');
            expect($('p')!.textContent).toBe('rest');
        });
    }

    it('swap content when the name is added, changed and removed', async () => {
        const errors = await collectErrors(async () => {
            await mount(
                '<renamed-slot><b slot="a">A</b><b slot="b">B</b>rest</renamed-slot>'
            );
            const controller = $('renamed-slot')![metadata];
            const shown = [$('h1')!.textContent];

            for (const name of ['a', 'b', null, 'a']) {
                controller.name = name;
                shown.push($('h1')!.textContent);
            }

            expect(shown).toEqual(['rest', 'A', 'B', 'rest', 'A']);
        });
        expect(errors).toEqual([]);
    });
});
