const path = require('path');
const express = require('express');
const session = require('express-session');
const MongoStore = require('connect-mongo');
const bcrypt = require('bcryptjs');
const { connectDb, getDb, closeDb, ObjectId } = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const MONGO_URL = process.env.MONGO_URL || 'mongodb://localhost:27017';
const MONGO_DB_NAME = 'shopkart_db';

app.use(express.json());
app.use(
  session({
    secret: process.env.SESSION_SECRET || 'ecommerce-shop-dev-secret',
    resave: false,
    saveUninitialized: false,
    store: MongoStore.create({
      mongoUrl: MONGO_URL,
      dbName: MONGO_DB_NAME,
      ttl: 7 * 24 * 60 * 60,
      autoRemove: 'native'
    }),
    cookie: { maxAge: 7 * 24 * 60 * 60 * 1000, httpOnly: true },
  })
);

// Return clean 400 responses for malformed JSON request bodies.
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON body.' });
  }
  return next(err);
});

// Support common admin URLs
app.get(['/admin', '/admin/', '/admin.html'], (req, res) => {
  res.redirect('/admin/index.html');
});

app.use(express.static(path.join(__dirname, 'public')));

function requireLogin(req, res, next) {
  if (!req.session.userId) return res.status(401).json({ error: 'Please sign in to continue.' });
  next();
}

function requireAdmin(req, res, next) {
  if (!req.session.userId) return res.status(401).json({ error: 'Please sign in.' });
  if (req.session.role !== 'admin') return res.status(403).json({ error: 'Admin access only.' });
  next();
}

app.get('/api/me', async (req, res) => {
  try {
    if (!req.session.userId) return res.json({ user: null });
    const db = getDb();
    const user = await db.collection('users').findOne({ _id: ObjectId.createFromHexString(req.session.userId) });
    if (!user) return res.json({ user: null });
    const { password_hash, ...userData } = user;
    res.json({ user: { ...userData, id: user._id } });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/profile', async (req, res) => {
  try {
    if (!req.session.userId) return res.status(401).json({ error: 'Unauthorized' });
    const { full_name, phone, address } = req.body || {};
    const db = getDb();
    await db.collection('users').updateOne(
      { _id: ObjectId.createFromHexString(req.session.userId) },
      { $set: { full_name: full_name || '', phone: phone || '', address: address || '', updated_at: new Date() } }
    );
    const user = await db.collection('users').findOne({ _id: ObjectId.createFromHexString(req.session.userId) });
    const { password_hash, ...userData } = user;
    res.json({ user: { ...userData, id: user._id } });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/register', async (req, res) => {
  try {
    const { email, password, full_name, phone, address } = req.body || {};
    if (!email || !password || !full_name) {
      return res.status(400).json({ error: 'Email, password, and full name are required.' });
    }
    const db = getDb();
    const existing = await db.collection('users').findOne({ email: email.trim().toLowerCase() });
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }
    const hash = bcrypt.hashSync(String(password), 10);
    const result = await db.collection('users').insertOne({
      email: email.trim().toLowerCase(),
      password_hash: hash,
      full_name: String(full_name).trim(),
      phone: phone || '',
      address: address || '',
      role: 'customer',
      created_at: new Date()
    });
    req.session.userId = result.insertedId.toString();
    req.session.role = 'customer';
    const user = await db.collection('users').findOne({ _id: result.insertedId });
    const { password_hash, ...userData } = user;
    res.json({ user: { ...userData, id: user._id } });
  } catch (e) {
    res.status(500).json({ error: 'Could not create account.' });
  }
});

app.post('/api/login', async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) return res.status(400).json({ error: 'Email and password required.' });
    const db = getDb();
    const user = await db.collection('users').findOne({ email: String(email).trim().toLowerCase() });
    if (!user || !bcrypt.compareSync(String(password), user.password_hash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    req.session.userId = user._id.toString();
    req.session.role = user.role;
    res.json({
      user: {
        id: user._id,
        email: user.email,
        full_name: user.full_name,
        phone: user.phone,
        address: user.address,
        role: user.role,
      },
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

app.get('/api/categories', async (req, res) => {
  try {
    const db = getDb();
    const rows = await db.collection('categories').find({}).toArray();
    res.json({ categories: rows.map(r => ({ id: r._id, name: r.name })) });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/products', async (req, res) => {
  try {
    const q = (req.query.q || '').trim();
    const categoryId = req.query.category ? req.query.category : null;
    const db = getDb();
    
    let filter = {};
    if (q) {
      filter = {
        $or: [
          { name: { $regex: q, $options: 'i' } },
          { description: { $regex: q, $options: 'i' } }
        ]
      };
    }
    if (categoryId && ObjectId.isValid(categoryId)) {
      filter.category_id = ObjectId.createFromHexString(categoryId);
    }

    const products = await db.collection('products').find(filter).toArray();
    
    const productsWithCategory = await Promise.all(
      products.map(async (p) => {
        let category_name = '';
        if (p.category_id) {
          const cat = await db.collection('categories').findOne({ _id: p.category_id });
          category_name = cat ? cat.name : '';
        }
        return { ...p, id: p._id, category_name };
      })
    );

    res.json({ products: productsWithCategory });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/products/:id', async (req, res) => {
  try {
    const id = req.params.id;
    if (!ObjectId.isValid(id)) return res.status(404).json({ error: 'Product not found.' });
    const db = getDb();
    const product = await db.collection('products').findOne({ _id: ObjectId.createFromHexString(id) });
    if (!product) return res.status(404).json({ error: 'Product not found.' });
    
    let category_name = '';
    if (product.category_id) {
      const cat = await db.collection('categories').findOne({ _id: product.category_id });
      category_name = cat ? cat.name : '';
    }
    
    res.json({ product: { ...product, id: product._id, category_name } });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/cart', requireLogin, async (req, res) => {
  try {
    const db = getDb();
    const items = await db.collection('cart_items').find({ user_id: ObjectId.createFromHexString(req.session.userId) }).toArray();
    
    const itemsWithDetails = await Promise.all(
      items.map(async (item) => {
        const product = await db.collection('products').findOne({ _id: item.product_id });
        return {
          product_id: item.product_id.toHexString(),
          quantity: item.quantity,
          name: product?.name || '',
          price: product?.price || 0,
          image_url: product?.image_url || '',
          stock: product?.stock || 0
        };
      })
    );

    res.json({ items: itemsWithDetails });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/cart', requireLogin, async (req, res) => {
  try {
    const productId = req.body.product_id;
    let qty = Math.max(1, Number(req.body.quantity) || 1);
    
    if (!ObjectId.isValid(productId)) return res.status(404).json({ error: 'Product not found.' });
    
    const db = getDb();
    const product = await db.collection('products').findOne({ _id: ObjectId.createFromHexString(productId) });
    if (!product) return res.status(404).json({ error: 'Product not found.' });
    
    qty = Math.min(qty, product.stock);
    
    const userId = ObjectId.createFromHexString(req.session.userId);
    const productObjectId = ObjectId.createFromHexString(productId);
    
    const existing = await db.collection('cart_items').findOne({ 
      user_id: userId, 
      product_id: productObjectId 
    });
    
    const newQty = Math.min(product.stock, (existing ? existing.quantity : 0) + qty);
    
    if (existing) {
      await db.collection('cart_items').updateOne(
        { user_id: userId, product_id: productObjectId },
        { $set: { quantity: newQty } }
      );
    } else {
      await db.collection('cart_items').insertOne({
        user_id: userId,
        product_id: productObjectId,
        quantity: newQty
      });
    }
    
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.patch('/api/cart/:productId', requireLogin, async (req, res) => {
  try {
    const productId = req.params.productId;
    const qty = Math.max(0, Number(req.body.quantity) || 0);
    
    if (!ObjectId.isValid(productId)) return res.status(404).json({ error: 'Product not found.' });
    
    const db = getDb();
    const product = await db.collection('products').findOne({ _id: ObjectId.createFromHexString(productId) });
    if (!product) return res.status(404).json({ error: 'Product not found.' });
    
    const userId = ObjectId.createFromHexString(req.session.userId);
    const productObjectId = ObjectId.createFromHexString(productId);
    
    if (qty === 0) {
      await db.collection('cart_items').deleteOne({ user_id: userId, product_id: productObjectId });
      return res.json({ ok: true });
    }
    
    const capped = Math.min(qty, product.stock);
    const result = await db.collection('cart_items').updateOne(
      { user_id: userId, product_id: productObjectId },
      { $set: { quantity: capped } }
    );
    
    if (result.matchedCount === 0) return res.status(404).json({ error: 'Cart line not found.' });
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/cart/:productId', requireLogin, async (req, res) => {
  try {
    const productId = req.params.productId;
    if (!ObjectId.isValid(productId)) return res.status(404).json({ error: 'Product not found.' });
    
    const db = getDb();
    const userId = ObjectId.createFromHexString(req.session.userId);
    const productObjectId = ObjectId.createFromHexString(productId);
    
    await db.collection('cart_items').deleteOne({ user_id: userId, product_id: productObjectId });
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/checkout', requireLogin, async (req, res) => {
  try {
    const db = getDb();
    const user = await db.collection('users').findOne({ _id: ObjectId.createFromHexString(req.session.userId) });
    
    if (req.session.role === 'admin') {
      return res.status(400).json({ error: 'Use a customer account to place orders.' });
    }
    
    const body = req.body || {};
    let addr = String(body.shipping_address || '').trim();
    
    if (!addr && (body.addr_line || body.addr_city || body.addr_pin)) {
      const line = [body.addr_line, body.addr_city, body.addr_pin].map((x) => String(x || '').trim()).filter(Boolean);
      if (body.addr_phone) line.push('Phone: ' + String(body.addr_phone).trim());
      addr = line.join('\n');
    }
    
    if (!addr) addr = String(user.address || '').trim();
    if (!addr) return res.status(400).json({ error: 'Shipping address is required.' });
    
    const pay = String(body.payment_method || 'cod').toLowerCase();
    const allowedPay = ['cod', 'upi', 'card'];
    const payment_method = allowedPay.includes(pay) ? pay : 'cod';
    
    const cartItems = await db.collection('cart_items').find({ user_id: ObjectId.createFromHexString(req.session.userId) }).toArray();
    if (!cartItems.length) return res.status(400).json({ error: 'Your cart is empty.' });
    
    // Validate stock and calculate total
    let total = 0;
    const orderLines = [];
    
    for (const item of cartItems) {
      const product = await db.collection('products').findOne({ _id: item.product_id });
      if (!product) return res.status(400).json({ error: 'Product not found.' });
      if (item.quantity > product.stock) {
        return res.status(400).json({ error: `Not enough stock for "${product.name}".` });
      }
      total += item.quantity * product.price;
      orderLines.push({ product_id: item.product_id, quantity: item.quantity, price: product.price });
    }
    
    // Create order in transaction-like manner
    const orderId = ObjectId.generate();
    const now = new Date();
    
    // Insert order
    await db.collection('orders').insertOne({
      _id: orderId,
      user_id: ObjectId.createFromHexString(req.session.userId),
      total: total,
      status: 'confirmed',
      shipping_address: addr,
      payment_method: payment_method,
      created_at: now
    });
    
    // Insert order items and update stock
    for (const line of orderLines) {
      await db.collection('order_items').insertOne({
        order_id: orderId,
        product_id: line.product_id,
        quantity: line.quantity,
        unit_price: line.price
      });
      
      await db.collection('products').updateOne(
        { _id: line.product_id },
        { $inc: { stock: -line.quantity } }
      );
    }
    
    // Clear cart
    await db.collection('cart_items').deleteMany({ user_id: ObjectId.createFromHexString(req.session.userId) });
    
    const order = await db.collection('orders').findOne({ _id: orderId });
    res.json({ order: { ...order, id: order._id } });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/orders', requireLogin, async (req, res) => {
  try {
    if (req.session.role === 'admin') {
      return res.status(400).json({ error: 'Use admin orders API.' });
    }
    
    const db = getDb();
    const orders = await db.collection('orders')
      .find({ user_id: ObjectId.createFromHexString(req.session.userId) })
      .sort({ _id: -1 })
      .toArray();
    
    res.json({ orders: orders.map(o => ({ ...o, id: o._id })) });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/orders/:id', requireLogin, async (req, res) => {
  try {
    const id = req.params.id;
    if (!ObjectId.isValid(id)) return res.status(404).json({ error: 'Order not found.' });
    
    const db = getDb();
    const order = await db.collection('orders').findOne({ _id: ObjectId.createFromHexString(id) });
    if (!order) return res.status(404).json({ error: 'Order not found.' });
    
    if (req.session.role !== 'admin' && order.user_id.toString() !== req.session.userId) {
      return res.status(403).json({ error: 'Forbidden.' });
    }
    
    const items = await db.collection('order_items').find({ order_id: order._id }).toArray();
    const itemsWithDetails = await Promise.all(
      items.map(async (item) => {
        const product = await db.collection('products').findOne({ _id: item.product_id });
        return {
          ...item,
          id: item._id,
          name: product?.name || '',
          image_url: product?.image_url || ''
        };
      })
    );
    
    let customer = null;
    if (req.session.role === 'admin') {
      customer = await db.collection('users').findOne({ _id: order.user_id });
    }
    
    res.json({ order: { ...order, id: order._id }, items: itemsWithDetails, customer });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/admin/summary', requireAdmin, async (req, res) => {
  try {
    const db = getDb();
    const customers = await db.collection('users').countDocuments({ role: 'customer' });
    const products = await db.collection('products').countDocuments();
    const orders = await db.collection('orders').countDocuments();
    
    const revenueResult = await db.collection('orders').aggregate([
      { $group: { _id: null, total: { $sum: '$total' } } }
    ]).toArray();
    
    const revenue = revenueResult.length > 0 ? revenueResult[0].total : 0;
    
    res.json({ customers, products, orders, revenue });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/admin/customers', requireAdmin, async (req, res) => {
  try {
    const db = getDb();
    const customers = await db.collection('users').aggregate([
      { $match: { role: 'customer' } },
      {
        $lookup: {
          from: 'orders',
          localField: '_id',
          foreignField: 'user_id',
          as: 'orders'
        }
      },
      {
        $project: {
          _id: 1,
          email: 1,
          full_name: 1,
          phone: 1,
          address: 1,
          created_at: 1,
          order_count: { $size: '$orders' }
        }
      },
      { $sort: { _id: -1 } }
    ]).toArray();
    
    res.json({ customers: customers.map(c => ({ ...c, id: c._id })) });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/admin/products', requireAdmin, async (req, res) => {
  try {
    const db = getDb();
    const products = await db.collection('products').aggregate([
      {
        $lookup: {
          from: 'categories',
          localField: 'category_id',
          foreignField: '_id',
          as: 'category'
        }
      },
      {
        $project: {
          _id: 1,
          name: 1,
          description: 1,
          price: 1,
          image_url: 1,
          category_id: 1,
          stock: 1,
          category_name: { $arrayElemAt: ['$category.name', 0] }
        }
      },
      { $sort: { _id: -1 } }
    ]).toArray();
    
    res.json({ products: products.map(p => ({ ...p, id: p._id })) });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/admin/products', requireAdmin, async (req, res) => {
  try {
    const { name, description, price, image_url, category_id, stock } = req.body || {};
    if (!name || price == null) return res.status(400).json({ error: 'Name and price are required.' });
    
    const db = getDb();
    let catId = null;
    if (category_id && ObjectId.isValid(category_id)) {
      catId = ObjectId.createFromHexString(category_id);
    }
    
    const result = await db.collection('products').insertOne({
      name: String(name),
      description: description != null ? String(description) : '',
      price: Number(price),
      image_url: image_url || 'https://picsum.photos/seed/newp/400/400',
      category_id: catId,
      stock: Math.max(0, Number(stock) || 0)
    });
    
    const product = await db.collection('products').findOne({ _id: result.insertedId });
    res.json({ product: { ...product, id: product._id } });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/admin/products/:id', requireAdmin, async (req, res) => {
  try {
    const id = req.params.id;
    if (!ObjectId.isValid(id)) return res.status(404).json({ error: 'Not found.' });
    
    const db = getDb();
    const objectId = ObjectId.createFromHexString(id);
    const cur = await db.collection('products').findOne({ _id: objectId });
    if (!cur) return res.status(404).json({ error: 'Not found.' });
    
    const b = req.body || {};
    const update = {};
    
    if (b.name != null) update.name = String(b.name);
    if (b.description != null) update.description = String(b.description);
    if (b.price != null) update.price = Number(b.price);
    if (b.image_url != null) update.image_url = String(b.image_url);
    if (b.category_id !== undefined) {
      update.category_id = b.category_id === null || b.category_id === '' ? null : ObjectId.createFromHexString(b.category_id);
    }
    if (b.stock != null) update.stock = Number(b.stock);
    
    await db.collection('products').updateOne({ _id: objectId }, { $set: update });
    const product = await db.collection('products').findOne({ _id: objectId });
    
    res.json({ product: { ...product, id: product._id } });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/admin/products/:id', requireAdmin, async (req, res) => {
  try {
    const id = req.params.id;
    if (!ObjectId.isValid(id)) return res.status(404).json({ error: 'Not found.' });
    
    const db = getDb();
    const objectId = ObjectId.createFromHexString(id);
    
    await db.collection('cart_items').deleteMany({ product_id: objectId });
    await db.collection('products').deleteOne({ _id: objectId });
    
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/admin/orders', requireAdmin, async (req, res) => {
  try {
    const db = getDb();
    const orders = await db.collection('orders').aggregate([
      {
        $lookup: {
          from: 'users',
          localField: 'user_id',
          foreignField: '_id',
          as: 'user'
        }
      },
      {
        $project: {
          _id: 1,
          user_id: 1,
          total: 1,
          status: 1,
          payment_method: 1,
          shipping_address: 1,
          created_at: 1,
          email: { $arrayElemAt: ['$user.email', 0] },
          full_name: { $arrayElemAt: ['$user.full_name', 0] },
          phone: { $arrayElemAt: ['$user.phone', 0] }
        }
      },
      { $sort: { _id: -1 } }
    ]).toArray();
    
    res.json({ orders: orders.map(o => ({ ...o, id: o._id })) });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/admin/database', requireAdmin, async (req, res) => {
  try {
    const db = getDb();
    const collections = await db.listCollections().toArray();
    
    const summary = [];
    for (const coll of collections) {
      const count = await db.collection(coll.name).countDocuments();
      summary.push({ name: coll.name, rows: count });
    }
    
    const recentOrders = await db.collection('orders').aggregate([
      {
        $lookup: {
          from: 'users',
          localField: 'user_id',
          foreignField: '_id',
          as: 'user'
        }
      },
      {
        $project: {
          _id: 1,
          user_id: 1,
          total: 1,
          status: 1,
          payment_method: 1,
          created_at: 1,
          email: { $arrayElemAt: ['$user.email', 0] },
          full_name: { $arrayElemAt: ['$user.full_name', 0] }
        }
      },
      { $sort: { _id: -1 } },
      { $limit: 8 }
    ]).toArray();
    
    res.json({
      engine: 'MongoDB',
      file: 'shopkart_db',
      pathHint: 'mongodb://localhost:27017',
      tables: summary,
      recentOrders: recentOrders.map(o => ({ ...o, id: o._id }))
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.patch('/api/admin/orders/:id', requireAdmin, async (req, res) => {
  try {
    const id = req.params.id;
    if (!ObjectId.isValid(id)) return res.status(404).json({ error: 'Not found.' });
    
    const status = (req.body && req.body.status) || '';
    const allowed = ['placed', 'confirmed', 'packed', 'shipped', 'delivered'];
    if (!allowed.includes(status)) return res.status(400).json({ error: 'Invalid status.' });
    
    const db = getDb();
    const objectId = ObjectId.createFromHexString(id);
    const result = await db.collection('orders').updateOne(
      { _id: objectId },
      { $set: { status } }
    );
    
    if (result.matchedCount === 0) return res.status(404).json({ error: 'Order not found.' });
    
    const order = await db.collection('orders').findOne({ _id: objectId });
    res.json({ order: { ...order, id: order._id } });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Analytics endpoint for visualization
app.get('/api/admin/analytics', requireAdmin, async (req, res) => {
  try {
    const db = getDb();
    
    // Revenue by month
    const revenueByMonth = await db.collection('orders').aggregate([
      {
        $group: {
          _id: {
            year: { $year: '$created_at' },
            month: { $month: '$created_at' }
          },
          revenue: { $sum: '$total' },
          orders: { $sum: 1 }
        }
      },
      { $sort: { '_id.year': 1, '_id.month': 1 } }
    ]).toArray();
    
    // Top products
    const topProducts = await db.collection('order_items').aggregate([
      {
        $group: {
          _id: '$product_id',
          total_quantity: { $sum: '$quantity' },
          total_revenue: { $sum: { $multiply: ['$quantity', '$unit_price'] } }
        }
      },
      { $sort: { total_quantity: -1 } },
      { $limit: 10 },
      {
        $lookup: {
          from: 'products',
          localField: '_id',
          foreignField: '_id',
          as: 'product'
        }
      },
      {
        $project: {
          _id: 1,
          product_name: { $arrayElemAt: ['$product.name', 0] },
          total_quantity: 1,
          total_revenue: 1
        }
      }
    ]).toArray();
    
    // Status distribution
    const statusDistribution = await db.collection('orders').aggregate([
      { $group: { _id: '$status', count: { $sum: 1 } } }
    ]).toArray();
    
    // Category distribution
    const categoryDistribution = await db.collection('products').aggregate([
      {
        $lookup: {
          from: 'categories',
          localField: 'category_id',
          foreignField: '_id',
          as: 'category'
        }
      },
      {
        $group: {
          _id: { $arrayElemAt: ['$category.name', 0] },
          count: { $sum: 1 },
          total_stock: { $sum: '$stock' }
        }
      }
    ]).toArray();
    
    res.json({
      revenueByMonth,
      topProducts,
      statusDistribution,
      categoryDistribution
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.use((req, res) => {
  if (req.path.startsWith('/api')) return res.status(404).json({ error: 'Not found.' });
  res.status(404).send('Not found');
});

async function startServer() {
  try {
    await connectDb();
    app.listen(PORT, () => {
      console.log(`Shop running at http://localhost:${PORT}`);
    });
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
}

process.on('SIGINT', async () => {
  console.log('Closing connection...');
  await closeDb();
  process.exit(0);
});

startServer();
