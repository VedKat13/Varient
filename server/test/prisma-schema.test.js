import assert from 'node:assert/strict';
import test from 'node:test';
import { Prisma } from '@prisma/client';

function fieldNames(modelName) {
	const model = Prisma.dmmf.datamodel.models.find(({ name }) => name === modelName);
	assert.ok(model, `Expected Prisma model ${modelName} to exist.`);
	return model.fields.map(({ name }) => name);
}

test('generated Prisma schema keeps trash and archive fields on their owning models', () => {
	assert.ok(fieldNames('Project').includes('trashedAt'));
	assert.ok(!fieldNames('Document').includes('trashedAt'));
	assert.ok(fieldNames('Branch').includes('archivedAt'));
});
