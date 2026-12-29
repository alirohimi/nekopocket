import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { parseBlocks } from '../src/lib/markdown';
import { Markdown } from '../src/components/Markdown';
it('recognizes a table after a paragraph without a blank line',()=>{
 const input='Plan\n| Asset | Deposit |\n| --- | ---: |\n| A\\|B | **123** |';
 const blocks=parseBlocks(input);
 expect(blocks.map(b=>b.t)).toEqual(['p','table']);
 const html=renderToStaticMarkup(createElement(Markdown,{text:input,className:'md'}));
 expect(html).toContain('<table');expect(html).toContain('scope="col"');expect(html).toContain('text-align:right');expect(html).toContain('A|B');expect(html).toContain('<strong>123</strong>');
});
it('does not render HTML or malformed tables as markup and terminates fences',()=>{
 expect(parseBlocks('| one | two |\n| --- |\n| hello | world |').map(b=>b.t)).toEqual(['p']);
 const html=renderToStaticMarkup(createElement(Markdown,{text:'| Asset | Value |\n| --- | --- |\n| <script> | 123 |'}));
 expect(html).toContain('&lt;script&gt;');expect(html).not.toContain('<script>');
 expect(parseBlocks('```js\nconst v=1;\n```').map(b=>b.t)).toEqual(['code']);
});
