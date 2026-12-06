const request = require('supertest');
const express = require('express');
const pool = require('../database/connection');

// Create express app for testing
const app = express();
app.use(express.json());
app.use('/product-categories', require('./productCategories'));

describe('Product Categories - Code Prefix & Next Code', () => {
  let testCategoryId;
  let testTypeId;

  beforeAll(async () => {
    // Create a test category
    const catResult = await pool.query(
      `INSERT INTO product_categories (name, display_order) VALUES ('TestCodeCat', 100) RETURNING id`
    );
    testCategoryId = catResult.rows[0].id;
  });

  afterAll(async () => {
    // Clean up test products, types, and category
    await pool.query(`DELETE FROM products WHERE name = 'TestCodeType'`);
    await pool.query(`DELETE FROM product_types WHERE name IN ('TestCodeType', 'TestCodeTypeNoPrefix', 'TestCodeNeutral')`);
    await pool.query(`DELETE FROM product_categories WHERE name = 'TestCodeCat'`);
  });

  afterEach(async () => {
    // Clean up test products between tests (types remain)
    await pool.query(`DELETE FROM products WHERE code LIKE 'TCT-%' OR code LIKE 'XX-%' OR code LIKE 'LHT-%'`);
    // Clean up types that may have been created during test
    if (testTypeId) {
      await pool.query(`DELETE FROM product_types WHERE id = $1`, [testTypeId]);
      testTypeId = null;
    }
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // code_prefix in CRUD operations
  // ═══════════════════════════════════════════════════════════════════════════

  describe('POST /:id/types (with code_prefix)', () => {
    it('should create a product type with code_prefix', async () => {
      const res = await request(app)
        .post(`/product-categories/${testCategoryId}/types`)
        .send({ name: 'TestCodeType', size_type: 'standard', code_prefix: 'tct' });

      expect(res.status).toBe(201);
      expect(res.body.name).toBe('TestCodeType');
      expect(res.body.code_prefix).toBe('TCT'); // Should be uppercased
      testTypeId = res.body.id;
    });

    it('should create a product type without code_prefix', async () => {
      const res = await request(app)
        .post(`/product-categories/${testCategoryId}/types`)
        .send({ name: 'TestCodeTypeNoPrefix', size_type: 'standard' });

      expect(res.status).toBe(201);
      expect(res.body.code_prefix).toBeNull();
      testTypeId = res.body.id;
    });
  });

  describe('PUT /types/:typeId (with code_prefix)', () => {
    it('should update code_prefix on a product type', async () => {
      // Create type first
      const createRes = await pool.query(
        `INSERT INTO product_types (name, category_id, size_type) VALUES ('TestCodeType', $1, 'standard') RETURNING id`,
        [testCategoryId]
      );
      testTypeId = createRes.rows[0].id;

      const res = await request(app)
        .put(`/product-categories/types/${testTypeId}`)
        .send({ code_prefix: 'tct' });

      expect(res.status).toBe(200);
      expect(res.body.code_prefix).toBe('TCT');
    });

    it('should clear code_prefix when set to empty string', async () => {
      // Create type with prefix
      const createRes = await pool.query(
        `INSERT INTO product_types (name, category_id, size_type, code_prefix) VALUES ('TestCodeType', $1, 'standard', 'TCT') RETURNING id`,
        [testCategoryId]
      );
      testTypeId = createRes.rows[0].id;

      const res = await request(app)
        .put(`/product-categories/types/${testTypeId}`)
        .send({ code_prefix: '' });

      expect(res.status).toBe(200);
      expect(res.body.code_prefix).toBeNull();
    });
  });

  describe('POST /neutral-types (with code_prefix)', () => {
    it('should create a neutral type with code_prefix', async () => {
      const res = await request(app)
        .post('/product-categories/neutral-types')
        .send({ name: 'TestCodeNeutral', size_type: 'none', code_prefix: 'XX' });

      expect(res.status).toBe(201);
      expect(res.body.code_prefix).toBe('XX');
      expect(res.body.category_id).toBeNull();
      testTypeId = res.body.id;
    });
  });

  describe('GET / (code_prefix in getAll)', () => {
    it('should return code_prefix in product types', async () => {
      // Create type with prefix
      const createRes = await pool.query(
        `INSERT INTO product_types (name, category_id, size_type, code_prefix) VALUES ('TestCodeType', $1, 'standard', 'TCT') RETURNING id`,
        [testCategoryId]
      );
      testTypeId = createRes.rows[0].id;

      const res = await request(app).get('/product-categories');

      expect(res.status).toBe(200);
      const cat = res.body.categories.find(c => c.name === 'TestCodeCat');
      expect(cat).toBeDefined();
      const type = cat.types.find(t => t.name === 'TestCodeType');
      expect(type).toBeDefined();
      expect(type.code_prefix).toBe('TCT');
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // GET /next-code — Auto code suggestion
  // ═══════════════════════════════════════════════════════════════════════════

  describe('GET /next-code', () => {
    it('should return 400 when neither type_id nor type_name is provided', async () => {
      const res = await request(app).get('/product-categories/next-code');
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/required/i);
    });

    it('should return null suggestion when no prefix and no existing products', async () => {
      // Create type without prefix
      const createRes = await pool.query(
        `INSERT INTO product_types (name, category_id, size_type) VALUES ('TestCodeType', $1, 'standard') RETURNING id`,
        [testCategoryId]
      );
      testTypeId = createRes.rows[0].id;

      const res = await request(app)
        .get('/product-categories/next-code')
        .query({ type_id: testTypeId, type_name: 'TestCodeType' });

      expect(res.status).toBe(200);
      expect(res.body.suggested_code).toBeNull();
      expect(res.body.prefix).toBeNull();
      expect(res.body.default_prefix).toBe('TE-'); // First 2 chars of 'TestCodeType'
    });

    it('should suggest first code when prefix is set but no products exist', async () => {
      // Create type with prefix
      const createRes = await pool.query(
        `INSERT INTO product_types (name, category_id, size_type, code_prefix) VALUES ('TestCodeType', $1, 'standard', 'TCT') RETURNING id`,
        [testCategoryId]
      );
      testTypeId = createRes.rows[0].id;

      const res = await request(app)
        .get('/product-categories/next-code')
        .query({ type_id: testTypeId, type_name: 'TestCodeType' });

      expect(res.status).toBe(200);
      expect(res.body.suggested_code).toBe('TCT-000001');
      expect(res.body.prefix).toBe('TCT-');
      expect(res.body.next_number).toBe(1);
    });

    it('should increment from highest existing product code', async () => {
      // Create type with prefix
      const createRes = await pool.query(
        `INSERT INTO product_types (name, category_id, size_type, code_prefix) VALUES ('TestCodeType', $1, 'standard', 'TCT') RETURNING id`,
        [testCategoryId]
      );
      testTypeId = createRes.rows[0].id;

      // Insert some test products
      await pool.query(
        `INSERT INTO products (code, name, rent, security_deposit) VALUES 
         ('TCT-000050', 'TestCodeType', 1000, 500),
         ('TCT-000101', 'TestCodeType', 1000, 500)`
      );

      const res = await request(app)
        .get('/product-categories/next-code')
        .query({ type_id: testTypeId, type_name: 'TestCodeType' });

      expect(res.status).toBe(200);
      expect(res.body.suggested_code).toBe('TCT-000102');
      expect(res.body.next_number).toBe(102);
    });

    it('should auto-detect prefix from existing products when no prefix saved', async () => {
      // Create type without prefix
      const createRes = await pool.query(
        `INSERT INTO product_types (name, category_id, size_type) VALUES ('TestCodeType', $1, 'standard') RETURNING id`,
        [testCategoryId]
      );
      testTypeId = createRes.rows[0].id;

      // Insert products with a consistent code pattern
      await pool.query(
        `INSERT INTO products (code, name, rent, security_deposit) VALUES 
         ('TCT-005', 'TestCodeType', 1000, 500),
         ('TCT-010', 'TestCodeType', 1000, 500)`
      );

      const res = await request(app)
        .get('/product-categories/next-code')
        .query({ type_id: testTypeId, type_name: 'TestCodeType' });

      expect(res.status).toBe(200);
      expect(res.body.suggested_code).toBe('TCT-011');
      expect(res.body.prefix).toBe('TCT-');
      expect(res.body.next_number).toBe(11);
    });

    it('should preserve padding width from existing codes', async () => {
      // Create type with prefix
      const createRes = await pool.query(
        `INSERT INTO product_types (name, category_id, size_type, code_prefix) VALUES ('TestCodeType', $1, 'standard', 'TCT') RETURNING id`,
        [testCategoryId]
      );
      testTypeId = createRes.rows[0].id;

      // Insert product with 3-digit padding
      await pool.query(
        `INSERT INTO products (code, name, rent, security_deposit) VALUES ('TCT-099', 'TestCodeType', 1000, 500)`
      );

      const res = await request(app)
        .get('/product-categories/next-code')
        .query({ type_id: testTypeId, type_name: 'TestCodeType' });

      expect(res.status).toBe(200);
      expect(res.body.suggested_code).toBe('TCT-100');
      expect(res.body.next_number).toBe(100);
    });

    it('should sort codes numerically, not alphabetically (mixed padding widths)', async () => {
      // This tests the exact real-world bug: LH-00312 (5-digit) sorts above
      // LH-000510 (6-digit) in string sort, but 510 > 312 numerically.
      const createRes = await pool.query(
        `INSERT INTO product_types (name, category_id, size_type, code_prefix) VALUES ('TestCodeType', $1, 'standard', 'TCT') RETURNING id`,
        [testCategoryId]
      );
      testTypeId = createRes.rows[0].id;

      // Insert codes with INCONSISTENT padding (like real data)
      await pool.query(
        `INSERT INTO products (code, name, rent, security_deposit) VALUES
         ('TCT-00312', 'TestCodeType', 1000, 500),
         ('TCT-000510', 'TestCodeType', 1000, 500),
         ('TCT-000001', 'TestCodeType', 1000, 500)`
      );

      const res = await request(app)
        .get('/product-categories/next-code')
        .query({ type_id: testTypeId, type_name: 'TestCodeType' });

      expect(res.status).toBe(200);
      // Must suggest 511 (510 + 1), NOT 313 (312 + 1)
      expect(res.body.suggested_code).toBe('TCT-000511');
      expect(res.body.next_number).toBe(511);
    });

    it('should use the correct prefix when same-named types exist in different categories', async () => {
      // Create a second category
      const cat2Res = await pool.query(
        `INSERT INTO product_categories (name, display_order) VALUES ('TestCodeCat2', 101) RETURNING id`
      );
      const cat2Id = cat2Res.rows[0].id;

      // Create same-named type in cat1 with prefix 'AA'
      const type1Res = await pool.query(
        `INSERT INTO product_types (name, category_id, size_type, code_prefix) VALUES ('SameName', $1, 'standard', 'AA') RETURNING id`,
        [testCategoryId]
      );
      const type1Id = type1Res.rows[0].id;

      // Create same-named type in cat2 with prefix 'BB'
      const type2Res = await pool.query(
        `INSERT INTO product_types (name, category_id, size_type, code_prefix) VALUES ('SameName', $1, 'standard', 'BB') RETURNING id`,
        [cat2Id]
      );
      const type2Id = type2Res.rows[0].id;

      // Request for type1 (AA prefix)
      const res1 = await request(app)
        .get('/product-categories/next-code')
        .query({ type_id: type1Id, type_name: 'SameName' });

      expect(res1.status).toBe(200);
      expect(res1.body.suggested_code).toBe('AA-000001');

      // Request for type2 (BB prefix)
      const res2 = await request(app)
        .get('/product-categories/next-code')
        .query({ type_id: type2Id, type_name: 'SameName' });

      expect(res2.status).toBe(200);
      expect(res2.body.suggested_code).toBe('BB-000001');

      // Cleanup
      await pool.query(`DELETE FROM product_types WHERE id IN ($1, $2)`, [type1Id, type2Id]);
      await pool.query(`DELETE FROM product_categories WHERE id = $1`, [cat2Id]);
    });

    it('should use global max across all products when prefix is shared between types', async () => {
      // Simulate: Lehenga (LH) and Vintage Lehenga (LH) share the same prefix
      const type1Res = await pool.query(
        `INSERT INTO product_types (name, category_id, size_type, code_prefix) VALUES ('FakeLehenga', $1, 'standard', 'LHT') RETURNING id`,
        [testCategoryId]
      );
      const type1Id = type1Res.rows[0].id;

      const type2Res = await pool.query(
        `INSERT INTO product_types (name, category_id, size_type, code_prefix) VALUES ('FakeVintageLehenga', $1, 'standard', 'LHT') RETURNING id`,
        [testCategoryId]
      );
      const type2Id = type2Res.rows[0].id;

      // Insert products: FakeLehenga has LHT-000100, FakeVintageLehenga has LHT-000050
      await pool.query(
        `INSERT INTO products (code, name, rent, security_deposit) VALUES
         ('LHT-000100', 'FakeLehenga', 1000, 500),
         ('LHT-000050', 'FakeVintageLehenga', 1000, 500)`
      );

      // Adding FakeVintageLehenga should suggest LHT-000101 (global max is 100), NOT LHT-000051
      const res = await request(app)
        .get('/product-categories/next-code')
        .query({ type_id: type2Id, type_name: 'FakeVintageLehenga' });

      expect(res.status).toBe(200);
      expect(res.body.suggested_code).toBe('LHT-000101');
      expect(res.body.next_number).toBe(101);

      // Adding FakeLehenga should also suggest LHT-000101
      const res2 = await request(app)
        .get('/product-categories/next-code')
        .query({ type_id: type1Id, type_name: 'FakeLehenga' });

      expect(res2.status).toBe(200);
      expect(res2.body.suggested_code).toBe('LHT-000101');

      // Cleanup
      await pool.query(`DELETE FROM products WHERE code LIKE 'LHT-%'`);
      await pool.query(`DELETE FROM product_types WHERE id IN ($1, $2)`, [type1Id, type2Id]);
    });
  });

  describe('Category & Type Route CRUD + Error Handling', () => {
    const productCategoriesService = require('../services/productCategoriesService');

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('POST / PUT /:id DELETE /:id covers category CRUD and error statuses', async () => {
      const createRes = await request(app)
        .post('/product-categories')
        .send({ name: 'RouteTestCat', display_order: 50 });
      expect(createRes.status).toBe(201);
      const catId = createRes.body.id;

      const dupRes = await request(app)
        .post('/product-categories')
        .send({ name: 'RouteTestCat' });
      expect(dupRes.status).toBe(409);

      const updRes = await request(app)
        .put(`/product-categories/${catId}`)
        .send({ name: 'RouteTestCatRenamed', display_order: 51 });
      expect(updRes.status).toBe(200);
      expect(updRes.body.name).toBe('RouteTestCatRenamed');

      const missingUpd = await request(app)
        .put('/product-categories/9999999')
        .send({ name: 'Nope' });
      expect(missingUpd.status).toBe(404);

      const typeRes = await request(app)
        .post(`/product-categories/${catId}/types`)
        .send({ name: 'RouteTestType', size_type: 'standard' });
      expect(typeRes.status).toBe(201);
      const tId = typeRes.body.id;

      const delTypeRes = await request(app).delete(`/product-categories/types/${tId}`);
      expect(delTypeRes.status).toBe(200);

      const delCatRes = await request(app).delete(`/product-categories/${catId}`);
      expect(delCatRes.status).toBe(200);

      await pool.query('DELETE FROM product_types WHERE id = $1', [tId]);
      await pool.query('DELETE FROM product_categories WHERE id = $1', [catId]);
    });

    it('maps service 23505 and 500 errors across productCategories routes', async () => {
      jest.spyOn(productCategoriesService, 'getAll').mockRejectedValueOnce(new Error('DB fail'));
      expect((await request(app).get('/product-categories')).status).toBe(500);

      jest.spyOn(productCategoriesService, 'create').mockRejectedValueOnce({ code: '23505' });
      expect((await request(app).post('/product-categories').send({ name: 'X' })).status).toBe(409);
      jest.spyOn(productCategoriesService, 'create').mockRejectedValueOnce(new Error('DB fail'));
      expect((await request(app).post('/product-categories').send({ name: 'X' })).status).toBe(500);

      jest.spyOn(productCategoriesService, 'update').mockRejectedValueOnce({ code: '23505' });
      expect((await request(app).put('/product-categories/1').send({ name: 'X' })).status).toBe(409);
      jest.spyOn(productCategoriesService, 'update').mockRejectedValueOnce(new Error('DB fail'));
      expect((await request(app).put('/product-categories/1').send({ name: 'X' })).status).toBe(500);

      jest.spyOn(productCategoriesService, 'delete').mockRejectedValueOnce({ status: 404, message: 'Not found' });
      expect((await request(app).delete('/product-categories/1')).status).toBe(404);
      jest.spyOn(productCategoriesService, 'delete').mockRejectedValueOnce(new Error('DB fail'));
      expect((await request(app).delete('/product-categories/1')).status).toBe(500);

      jest.spyOn(productCategoriesService, 'getNextCode').mockRejectedValueOnce(new Error('DB fail'));
      expect((await request(app).get('/product-categories/next-code?type_name=X')).status).toBe(500);

      jest.spyOn(productCategoriesService, 'addType').mockRejectedValueOnce({ code: '23505' });
      expect((await request(app).post('/product-categories/1/types').send({ name: 'X', size_type: 'standard' })).status).toBe(409);
      jest.spyOn(productCategoriesService, 'addType').mockRejectedValueOnce(new Error('DB fail'));
      expect((await request(app).post('/product-categories/1/types').send({ name: 'X', size_type: 'standard' })).status).toBe(500);

      jest.spyOn(productCategoriesService, 'addNeutralType').mockRejectedValueOnce({ code: '23505' });
      expect((await request(app).post('/product-categories/neutral-types').send({ name: 'X', size_type: 'none' })).status).toBe(409);
      jest.spyOn(productCategoriesService, 'addNeutralType').mockRejectedValueOnce(new Error('DB fail'));
      expect((await request(app).post('/product-categories/neutral-types').send({ name: 'X', size_type: 'none' })).status).toBe(500);

      jest.spyOn(productCategoriesService, 'updateType').mockRejectedValueOnce({ code: '23505' });
      expect((await request(app).put('/product-categories/types/1').send({ name: 'X' })).status).toBe(409);
      jest.spyOn(productCategoriesService, 'updateType').mockRejectedValueOnce(new Error('DB fail'));
      expect((await request(app).put('/product-categories/types/1').send({ name: 'X' })).status).toBe(500);

      jest.spyOn(productCategoriesService, 'deleteType').mockRejectedValueOnce({ status: 404, message: 'Not found' });
      expect((await request(app).delete('/product-categories/types/1')).status).toBe(404);
      jest.spyOn(productCategoriesService, 'deleteType').mockRejectedValueOnce(new Error('DB fail'));
      expect((await request(app).delete('/product-categories/types/1')).status).toBe(500);
    });
  });
});
