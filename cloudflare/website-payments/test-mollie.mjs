import assert from 'node:assert/strict';
import {mollieQuote} from './worker.mjs';
for(const [sku,country,gross,vat,shipping] of [['book_paperback','NL',2894,239,495],['book_paperback','BE',3094,255,695],['book_ebook','NL',1399,116,0],['book_ebook','BE',1399,116,0],['book_bundle','NL',3798,314,0],['book_bundle','BE',3798,314,0],['masterclass_2027_01_25','NL',2950,512,0]]){const q=mollieQuote(sku,country,1);assert.deepEqual([q.gross,q.vat,q.shipping],[gross,vat,shipping]);}
assert.throws(()=>mollieQuote('book_paperback','DE',1));assert.throws(()=>mollieQuote('unknown','NL',1));assert.throws(()=>mollieQuote('book_ebook','NL',0));assert.throws(()=>mollieQuote('masterclass_2027_01_25','BE',1));
console.log('GROEN: 11 Mollie productie prijs- en validatiecontroles');
