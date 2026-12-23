import { beforeEach, describe, expect, it } from 'vitest';
import { component, html, metadata } from '../../src/fudgel.js';
import { $, collectErrors, mount } from '../support/dom.js';

const template = html`
    <div id="box" @click.outside="hit('outside')"><b id="inside">in</b></div>
    <u id="elsewhere">out</u>
    <div @click="hit('parent')">
        <i id="stop" @click.stop="hit('stop')">x</i>
        <i id="self" @click.self="hit('self')"><b id="child">x</b></i>
        <i id="once" @click.once="hit('once')">x</i>
        <i id="prevent" @click.prevent="hit('prevent')">x</i>
    </div>
    <i id="mouse"
        @mousedown.left="hit('left')"
        @mousedown.middle="hit('middle')"
        @mousedown.right="hit('right')"
        @mouseup.shift="hit('shift')"
        @mouseup.alt="hit('alt')"
        @mouseup.meta="hit('meta')"
    >x</i>
    <input @keydown.enter="hit('enter')" />
`;

for (const useShadow of [false, true]) {
    const tag = useShadow ? 'modifiers-shadow' : 'modifiers-light';
    component(
        tag,
        { template, useShadow },
        class {
            hits: string[] = [];

            hit(name: string) {
                this.hits.push(name);
            }
        }
    );

    describe(`event modifiers in ${tag}`, () => {
        let host: HTMLElement;
        const fire = (selector: string, event: Event) =>
            $(selector, host.shadowRoot || host)!.dispatchEvent(event);
        const click = (selector: string) =>
            fire(
                selector,
                new MouseEvent('click', {
                    bubbles: true,
                    cancelable: true,
                    composed: true,
                })
            );
        // Take what was called since the last time, without "outside" unless
        // that is what is tested.
        const hits = (all?: boolean): string[] =>
            host[metadata].hits
                .splice(0)
                .filter((name: string) => all || name != 'outside');

        beforeEach(async () => {
            await mount(`<${tag}></${tag}>`);
            host = $(tag)!;
        });

        it('outside ignores clicks on the element and its content', () => {
            click('#inside');
            click('#box');
            expect(hits(true)).toEqual([]);
            click('#elsewhere');
            expect(hits(true)).toEqual(['outside']);
        });

        it('stop, self, once and prevent', () => {
            click('#stop');
            expect(hits()).toEqual(['stop']);
            click('#child');
            expect(hits()).toEqual(['parent']);
            click('#self');
            expect(hits()).toEqual(['self', 'parent']);
            click('#once');
            click('#once');
            expect(hits()).toEqual(['once', 'parent', 'parent']);
            expect(click('#prevent')).toBe(false);
        });

        it('mouse buttons and held keys', () => {
            for (const button of [0, 1, 2]) {
                fire('#mouse', new MouseEvent('mousedown', { button }));
            }

            expect(hits()).toEqual(['left', 'middle', 'right']);

            for (const key of ['shiftKey', 'altKey', 'metaKey']) {
                fire('#mouse', new MouseEvent('mouseup', { [key]: true }));
            }

            expect(hits()).toEqual(['shift', 'alt', 'meta']);
        });

        it('a key event without a key, as autofill sends, is ignored', async () => {
            const errors = await collectErrors(() => {
                fire('input', new Event('keydown'));
            });
            expect(errors).toEqual([]);
            expect(hits()).toEqual([]);
        });
    });
}
