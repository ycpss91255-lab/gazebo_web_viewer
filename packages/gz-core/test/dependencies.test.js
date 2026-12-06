import assert from 'node:assert/strict';
import test from 'node:test';
import { XMLParser, XMLValidator } from 'fast-xml-parser';

test('the patched XML parser preserves attributes and entities used by gzweb SDF parsing', () => {
  const options = { ignoreAttributes: false, attributeNamePrefix: '@', htmlEntities: true };
  const source = '<sdf version="1.9"><model name="example"><description>A &amp; B</description></model></sdf>';
  assert.equal(XMLValidator.validate(source, options), true);
  const { sdf } = new XMLParser(options).parse(source);
  assert.equal(sdf['@version'], '1.9');
  assert.equal(sdf.model['@name'], 'example');
  assert.equal(sdf.model.description, 'A & B');
});
