import { describe, beforeEach, expect, it } from 'vitest';
import { component, metadata } from '../../src/fudgel.js';
import { $, $$, click, expectCount, expectText, expectValue, mount } from '../support/dom.js';

component(
    'test-element',
    {
        template:
            '<button @click="changeSize()">Change Size</button><div id="item{{index}}" *repeat="size">Item {{index}}</div>',
    },
    class {
        size = 3;
        nextSizes = [5, 3];

        changeSize() {
            const item = this.nextSizes.shift();
            this.nextSizes.push(item);
            this.size = item;
        }
    }
);

describe('repeat', () => {
    beforeEach(() => mount('<test-element></test-element>'));

    it('toggles based on an internal value', async () => {
        await expectCount('test-element div', 3);
        await expectText('#item0', 'Item 0');
        await expectText('#item1', 'Item 1');
        await expectText('#item2', 'Item 2');
        await click('button');
        await expectCount('test-element div', 5);
        // Growing appends; the new items come after the old ones. Indexes start at 0.
        await expectValue(() => $$('test-element div').map(d => d.textContent).join('|'), 'Item 0|Item 1|Item 2|Item 3|Item 4');
        await expectText('#item0', 'Item 0');
        await expectText('#item1', 'Item 1');
        await expectText('#item2', 'Item 2');
        await expectText('#item3', 'Item 3');
        await expectText('#item4', 'Item 4');
        await click('button');
        await expectCount('test-element div', 3);
        await expectText('#item0', 'Item 0');
        await expectText('#item1', 'Item 1');
        await expectText('#item2', 'Item 2');
    });
});

component(
    'repeat-count',
    { template: '<i *repeat="count as n">{{n}}</i>' },
    class {
        count: any = 2;
    }
);

describe('repeat with a named index', () => {
    it('treats anything that is not a number as 0', async () => {
        await mount('<repeat-count></repeat-count>');
        const controller = $('repeat-count')![metadata];

        for (const empty of [undefined, null, 'x', -1]) {
            controller.count = 2;
            expect($$('i').map(i => i.textContent)).toEqual(['0', '1']);
            controller.count = empty;
            expect($$('i')).toEqual([]);
        }
    });
});
