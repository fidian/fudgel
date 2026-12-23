// Fudgel under a strict Content-Security-Policy, in an iframe that has one.
// The page runs the built library because the policy blocks inline modules.
import { afterEach, describe, expect, it } from 'vitest';
import { expectValue } from '../support/dom.js';

const policy = "default-src 'none'; script-src 'self'; style-src 'self'";
const red = 'rgb(255, 0, 0)';

const load = async (csp: string) => {
    const iframe = document.createElement('iframe');
    iframe.srcdoc = `<!DOCTYPE html>
        <meta http-equiv="Content-Security-Policy" content="${csp}">
        <body><script src="/e2e/fudgel.umd.js"></script></body>`;
    const loaded = new Promise(resolve => (iframe.onload = resolve));
    document.body.append(iframe);
    await loaded;

    return iframe.contentWindow as any;
};

const define = (win: any, tag: string, useShadow: boolean) => {
    win.Fudgel.component(
        tag,
        {
            style: ':host { display: block } p { color: red }',
            template: '<p>{{word}}</p>',
            useShadow,
        },
        class {
            word = 'styled';
        }
    );
    win.document.body.insertAdjacentHTML(
        'beforeend',
        `<${tag}></${tag}><${tag}></${tag}><div id="other"></div>`
    );

    return [...win.document.querySelectorAll(tag)] as HTMLElement[];
};

const color = (win: any, host: HTMLElement) => {
    const p = (host.shadowRoot || host).querySelector('p');

    return p && win.getComputedStyle(p).color;
};

describe('Content-Security-Policy without inline styles', () => {
    afterEach(() => {
        document.body.innerHTML = '';
    });

    for (const useShadow of [false, true]) {
        const name = useShadow ? 'shadow' : 'light';

        it(`still styles a component in the ${name} DOM`, async () => {
            const win = await load(policy);
            const hosts = define(win, `csp-${name}`, useShadow);

            for (const host of hosts) {
                await expectValue(() => color(win, host), red);
            }

            const root = hosts[0].shadowRoot || win.document;
            expect(root.adoptedStyleSheets.length).toBe(1);

            // Moving the element applies the template again, but must not
            // add another sheet.
            win.document.querySelector('#other').append(hosts[0]);
            await expectValue(() => color(win, hosts[0]), red);
            expect(root.adoptedStyleSheets.length).toBe(1);
        });
    }

    it('uses only the style element when inline styles are allowed', async () => {
        const win = await load(`${policy} 'unsafe-inline'`);
        const [host] = define(win, 'csp-inline', false);
        await expectValue(() => color(win, host), red);
        expect(win.document.adoptedStyleSheets.length).toBe(0);
    });

    it('applies a .style binding, which a style attribute would not', async () => {
        const win = await load(policy);
        win.Fudgel.component(
            'csp-binding',
            { template: '<p .style="look">x</p>' },
            class {
                look = 'color: red';
            }
        );
        win.document.body.append(win.document.createElement('csp-binding'));
        await expectValue(
            () => color(win, win.document.querySelector('csp-binding')),
            red
        );
    });
});
