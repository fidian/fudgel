import { describe, expect, it } from 'vitest';
import { component, defineSlotComponent, html, metadata } from '../../src/fudgel.js';
import { $, collectErrors, mount, tick } from '../support/dom.js';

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

// The browser's own <slot> is the reference, so the same template is used
// with and without a shadow root.
const fallbackTemplate = html`<h1><slot name="{{name}}">Untitled {{word}}<i *if="more">!</i></slot></h1><p><slot>Empty</slot></p>`;

for (const useShadow of [false, true]) {
    const tag = useShadow ? 'fallback-shadow' : 'fallback-light';

    component(
        tag,
        { template: fallbackTemplate, useShadow },
        class {
            name = 'title';
            word = 'page';
            more = false;
        }
    );

    describe(`default slot content in ${tag}`, () => {
        // What a person sees in a slot
        const shown = (selector: string) => {
            const root = $(tag)!.shadowRoot || $(tag)!;
            const slot = $(selector, root)!.firstElementChild!;
            const assigned = useShadow
                ? (slot as HTMLSlotElement).assignedNodes()
                : [];

            return assigned.length
                ? assigned.map(node => node.textContent).join('')
                : slot.textContent;
        };

        it('shows only without content', async () => {
            await mount(`<${tag}></${tag}>`);
            expect([shown('h1'), shown('p')]).toEqual(['Untitled page', 'Empty']);

            await mount(`<${tag}><b slot="title">Hello</b></${tag}>`);
            expect([shown('h1'), shown('p')]).toEqual(['Hello', 'Empty']);

            await mount(`<${tag}>rest</${tag}>`);
            expect([shown('h1'), shown('p')]).toEqual(['Untitled page', 'rest']);
        });

        it('keeps working while it is hidden', async () => {
            await mount(`<${tag}><b slot="title">Hello</b></${tag}>`);
            const controller = $(tag)![metadata];
            const seen: (string | null)[] = [];

            for (const change of [
                { name: 'none' },
                { name: 'title' },
                { word: 'book', more: true },
                { name: 'none' },
                { more: false },
                { name: 'title' },
            ]) {
                Object.assign(controller, change);
                seen.push(shown('h1'));
            }

            expect(seen).toEqual([
                'Untitled page',
                'Hello',
                'Hello',
                'Untitled book!',
                'Untitled book',
                'Hello',
            ]);
        });
    });
}

component('moved-slots', {
    template: html`<h1><slot name="title">Untitled</slot></h1><p><slot>Empty</slot></p>`,
});
component('moved-twice', {
    template: html`<div><moved-slots><b slot="title">In</b><slot></slot></moved-slots></div>`,
});
component(
    'moved-outer',
    {
        template: html`
            <section></section>
            <moved-slots id="one"><button slot="title" @click="inc()">{{count}}</button><input /></moved-slots>
            <ul><li *for="x of items track x"><moved-slots><b slot="title">{{x}}</b><u>{{count}}</u></moved-slots></li></ul>
        `,
    },
    class {
        count = 0;
        items = ['a', 'b', 'c'];

        inc() {
            this.count += 1;
        }
    }
);

describe('moving an element with slot-like content', () => {
    it('keeps bindings, listeners and typed text', async () => {
        const errors = await collectErrors(async () => {
            await mount('<moved-outer></moved-outer>');
            const button = $('button')!;
            const input = $<HTMLInputElement>('input')!;
            button.click();
            input.value = 'typed';

            for (const count of ['2', '3']) {
                const target = count == '2' ? $('section')! : $('moved-outer')!;
                target.append($('#one')!);
                await tick();
                expect($('#one h1 button')).toBe(button);
                expect($('#one p input')).toBe(input);
                expect(input.value).toBe('typed');
                button.click();
                expect(button.textContent).toBe(count);
                expect($('#one')!.textContent).toBe(count);
            }
        });
        expect(errors).toEqual([]);
    });

    it('keeps rows of a reordered list working', async () => {
        await mount('<moved-outer></moved-outer>');
        const controller = $('moved-outer')![metadata];
        const rows = () =>
            [...document.querySelectorAll('li')].map(li => [
                li.querySelector('h1')!.textContent,
                li.querySelector('p')!.textContent,
            ]);
        controller.items = ['c', 'a', 'b'];
        await tick();
        controller.count = 7;
        expect(rows()).toEqual([
            ['c', '7'],
            ['a', '7'],
            ['b', '7'],
        ]);
    });

    it('works for content that is projected twice', async () => {
        const errors = await collectErrors(async () => {
            await mount('<moved-twice><i>deep</i></moved-twice><section></section>');
            const deep = $('i')!;
            $('section')!.append($('moved-twice')!);
            await tick();
            expect($('section p i')).toBe(deep);
            expect($('section h1')!.textContent).toBe('In');
            expect($('section p')!.textContent).toBe('deep');
        });
        expect(errors).toEqual([]);
    });

    it('gives the content back when removed, without the default', async () => {
        await mount('<moved-slots>x<b slot="title">T</b></moved-slots><moved-slots></moved-slots>');
        const [filled, empty] = document.querySelectorAll('moved-slots');
        filled.remove();
        empty.remove();
        await tick();
        expect(filled.querySelector('h1')).toBe(null);
        expect([...filled.childNodes].map(n => n.textContent).sort()).toEqual(['T', 'x']);
        expect(empty.childNodes.length).toBe(0);
    });
});
