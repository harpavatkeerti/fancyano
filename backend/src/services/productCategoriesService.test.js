/**
 * productCategoriesService.test.js
 *
 * Comprehensive integration tests for ProductCategoriesService.
 */

const pool = require('../database/connection');
const productCategoriesService = require('./productCategoriesService');

describe('ProductCategoriesService', () => {
  const createdCatIds = [];
  const createdTypeIds = [];
  const createdProductIds = [];

  afterEach(async () => {
    if (createdProductIds.length > 0) {
      await pool.query('DELETE FROM products WHERE id = ANY($1)', [createdProductIds]);
      createdProductIds.length = 0;
    }
    if (createdTypeIds.length > 0) {
      await pool.query('DELETE FROM product_types WHERE id = ANY($1)', [createdTypeIds]);
      createdTypeIds.length = 0;
    }
    if (createdCatIds.length > 0) {
      await pool.query('DELETE FROM product_types WHERE category_id = ANY($1)', [createdCatIds]);
      await pool.query('DELETE FROM product_categories WHERE id = ANY($1)', [createdCatIds]);
      createdCatIds.length = 0;
    }
  });

  describe('Category CRUD', () => {
    it('create validates name, prevents duplicate, auto-assigns display_order, and supports explicit order', async () => {
      await expect(productCategoriesService.create('   ')).rejects.toMatchObject({ status: 400 });

      const cat1 = await productCategoriesService.create('  PCS Cat A  ');
      createdCatIds.push(cat1.id);
      expect(cat1.name).toBe('PCS Cat A');
      expect(typeof cat1.display_order).toBe('number');

      const cat2 = await productCategoriesService.create('PCS Cat B', 42);
      createdCatIds.push(cat2.id);
      expect(cat2.display_order).toBe(42);

      await expect(productCategoriesService.create('pcs cat a')).rejects.toMatchObject({ status: 409 });
    });

    it('update updates name/display_order and rejects empty payload or missing category', async () => {
      const cat = await productCategoriesService.create('PCS Update Cat');
      createdCatIds.push(cat.id);

      await expect(productCategoriesService.update(cat.id, {})).rejects.toMatchObject({ status: 400 });
      await expect(productCategoriesService.update(9999999, { name: 'X' })).rejects.toMatchObject({ status: 404 });

      const updated = await productCategoriesService.update(cat.id, { name: '  PCS Updated  ', display_order: 7 });
      expect(updated.name).toBe('PCS Updated');
      expect(updated.display_order).toBe(7);
    });

    it('delete blocks if products are assigned, soft-deletes category + its types otherwise, and throws 404 when missing', async () => {
      await expect(productCategoriesService.delete(9999999)).rejects.toMatchObject({ status: 404 });

      const cat = await productCategoriesService.create('PCS Del Cat');
      createdCatIds.push(cat.id);

      const t = await productCategoriesService.addType(cat.id, { name: 'PCS Del Type', size_type: 'standard' });
      createdTypeIds.push(t.id);

      const prod = await pool.query(
        `INSERT INTO products (code, name, rent, security_deposit, category_id)
         VALUES ('PCS-DEL-1', 'PCS Del Type', 1000, 500, $1) RETURNING id`,
        [cat.id]
      );
      createdProductIds.push(prod.rows[0].id);

      await expect(productCategoriesService.delete(cat.id)).rejects.toMatchObject({ status: 409 });

      await pool.query('DELETE FROM products WHERE id = $1', [prod.rows[0].id]);
      createdProductIds.length = 0;

      const res = await productCategoriesService.delete(cat.id);
      expect(res.message).toBe('Category deleted');
      expect(res.category.is_active).toBe(false);

      const typeRow = await pool.query('SELECT is_active FROM product_types WHERE id = $1', [t.id]);
      expect(typeRow.rows[0].is_active).toBe(false);
    });
  });

  describe('Product Type CRUD & Reactivation', () => {
    it('addType validates inputs, checks category existence, and reactivates soft-deleted type', async () => {
      await expect(productCategoriesService.addType(1, { name: '', size_type: 'standard' })).rejects.toMatchObject({ status: 400 });
      await expect(productCategoriesService.addType(1, { name: 'Valid', size_type: 'invalid' })).rejects.toMatchObject({ status: 400 });
      await expect(productCategoriesService.addType(9999999, { name: 'Valid', size_type: 'standard' })).rejects.toMatchObject({ status: 404 });

      const cat = await productCategoriesService.create('PCS Type Cat');
      createdCatIds.push(cat.id);

      const t1 = await productCategoriesService.addType(cat.id, {
        name: 'PCS Kurta',
        size_type: 'numeric',
        code_prefix: 'pk',
      });
      createdTypeIds.push(t1.id);
      expect(t1.code_prefix).toBe('PK');

      // Soft-delete it
      await productCategoriesService.deleteType(t1.id);

      // Re-adding same name under same category reactivates existing row
      const reactivated = await productCategoriesService.addType(cat.id, {
        name: 'PCS Kurta',
        size_type: 'standard',
        display_order: 5,
        code_prefix: 'pk2',
      });
      expect(reactivated.id).toBe(t1.id);
      expect(reactivated.is_active).toBe(true);
      expect(reactivated.size_type).toBe('standard');
      expect(reactivated.code_prefix).toBe('PK2');
    });

    it('addNeutralType validates inputs, creates neutral type, and reactivates soft-deleted neutral type', async () => {
      await expect(productCategoriesService.addNeutralType({ name: '', size_type: 'none' })).rejects.toMatchObject({ status: 400 });
      await expect(productCategoriesService.addNeutralType({ name: 'N', size_type: 'bad' })).rejects.toMatchObject({ status: 400 });

      const nt = await productCategoriesService.addNeutralType({
        name: 'PCS Dupatta Neutral',
        size_type: 'none',
        code_prefix: 'dn',
      });
      createdTypeIds.push(nt.id);
      expect(nt.category_id).toBeNull();
      expect(nt.display_order).toBe(90);

      await productCategoriesService.deleteType(nt.id);

      const reactivated = await productCategoriesService.addNeutralType({
        name: 'PCS Dupatta Neutral',
        size_type: 'fancy',
        display_order: 95,
        code_prefix: 'dn2',
      });
      expect(reactivated.id).toBe(nt.id);
      expect(reactivated.is_active).toBe(true);
      expect(reactivated.size_type).toBe('fancy');
      expect(reactivated.code_prefix).toBe('DN2');

      const all = await productCategoriesService.getAll();
      const virtualCat = all.categories.find((c) => c.id === null);
      expect(virtualCat).toBeDefined();
      expect(virtualCat.name).toBe('Accessories & Others');
    });

    it('updateType updates all fields and validates size_type, empty payload, and 404', async () => {
      const cat = await productCategoriesService.create('PCS UpdateType Cat');
      createdCatIds.push(cat.id);
      const t = await productCategoriesService.addType(cat.id, { name: 'PCS UT', size_type: 'none' });
      createdTypeIds.push(t.id);

      await expect(productCategoriesService.updateType(t.id, {})).rejects.toMatchObject({ status: 400 });
      await expect(productCategoriesService.updateType(t.id, { size_type: 'nope' })).rejects.toMatchObject({ status: 400 });
      await expect(productCategoriesService.updateType(9999999, { name: 'X' })).rejects.toMatchObject({ status: 404 });

      const updated = await productCategoriesService.updateType(t.id, {
        name: '  PCS UT2  ',
        size_type: 'fancy',
        display_order: 12,
        measurement_template_id: null,
        code_prefix: 'ut',
      });
      expect(updated.name).toBe('PCS UT2');
      expect(updated.size_type).toBe('fancy');
      expect(updated.display_order).toBe(12);
      expect(updated.code_prefix).toBe('UT');
    });

    it('deleteType handles 404, 409 when products use it, and soft-delete success', async () => {
      await expect(productCategoriesService.deleteType(9999999)).rejects.toMatchObject({ status: 404 });

      const cat = await productCategoriesService.create('PCS DelType Cat');
      createdCatIds.push(cat.id);
      const t = await productCategoriesService.addType(cat.id, { name: 'PCS InUse Type', size_type: 'standard' });
      createdTypeIds.push(t.id);

      const prod = await pool.query(
        `INSERT INTO products (code, name, rent, security_deposit) VALUES ('PCS-INUSE-1', 'PCS InUse Type', 500, 200) RETURNING id`
      );
      createdProductIds.push(prod.rows[0].id);

      await expect(productCategoriesService.deleteType(t.id)).rejects.toMatchObject({ status: 409 });

      await pool.query('DELETE FROM products WHERE id = $1', [prod.rows[0].id]);
      createdProductIds.length = 0;

      const res = await productCategoriesService.deleteType(t.id);
      expect(res.message).toBe('Product type deleted');
      expect(res.productType.is_active).toBe(false);
    });
  });

  describe('getNextCode edge cases', () => {
    it('handles missing params, blank typeName, and non-alpha existing product code', async () => {
      await expect(productCategoriesService.getNextCode(null, null)).rejects.toMatchObject({ status: 400 });

      const blankRes = await productCategoriesService.getNextCode(null, '   ');
      expect(blankRes).toEqual({ suggested_code: null, prefix: null, next_number: null, default_prefix: null });

      const prod = await pool.query(
        `INSERT INTO products (code, name, rent, security_deposit) VALUES ('123456', 'PCS NumericOnlyType', 500, 200) RETURNING id`
      );
      createdProductIds.push(prod.rows[0].id);

      const numRes = await productCategoriesService.getNextCode(null, 'PCS NumericOnlyType');
      expect(numRes.suggested_code).toBeNull();
      expect(numRes.default_prefix).toBe('PC-');
    });
  });
});

