const { MongoClient, ObjectId } = require('mongodb');
const bcrypt = require('bcryptjs');

const MONGO_URL = process.env.MONGO_URL || 'mongodb://localhost:27017';
const DB_NAME = 'shopkart_db';

let client;
let db;

async function connectDb() {
  try {
    client = new MongoClient(MONGO_URL);
    await client.connect();
    db = client.db(DB_NAME);
    
    // Create collections if they don't exist
    const collections = await db.listCollections().toArray();
    const collectionNames = collections.map(c => c.name);
    
    if (!collectionNames.includes('users')) {
      await db.createCollection('users');
    }
    await db.collection('users').createIndex({ email: 1 }, { unique: true });
    
    if (!collectionNames.includes('categories')) {
      await db.createCollection('categories');
    }
    
    if (!collectionNames.includes('products')) {
      await db.createCollection('products');
    }
    await db.collection('products').createIndex({ category_id: 1 });
    
    if (!collectionNames.includes('cart_items')) {
      await db.createCollection('cart_items');
    }
    await db.collection('cart_items').createIndex({ user_id: 1, product_id: 1 }, { unique: true });
    
    if (!collectionNames.includes('orders')) {
      await db.createCollection('orders');
    }
    await db.collection('orders').createIndex({ user_id: 1 });
    await db.collection('orders').createIndex({ created_at: -1 });
    
    if (!collectionNames.includes('order_items')) {
      await db.createCollection('order_items');
    }
    await db.collection('order_items').createIndex({ order_id: 1 });
    
    console.log('Connected to MongoDB');
    await initializeData();
  } catch (error) {
    console.error('MongoDB connection error:', error);
    throw error;
  }
}

async function initializeData() {
  try {
    // Create admin user if doesn't exist
    const adminExists = await db.collection('users').findOne({ email: 'admin@shop.local' });
    if (!adminExists) {
      const hash = bcrypt.hashSync('Admin@123', 10);
      await db.collection('users').insertOne({
        email: 'admin@shop.local',
        password_hash: hash,
        full_name: 'Store Admin',
        phone: '0000000000',
        address: 'Warehouse, India',
        role: 'admin',
        created_at: new Date()
      });
      console.log('Admin user created');
    }

    // Create categories if don't exist
    const catCount = await db.collection('categories').countDocuments();
    if (catCount === 0) {
      const categories = ['Electronics', 'Fashion', 'Home', 'Appliances', 'Books'];
      const catDocs = categories.map(name => ({ name }));
      await db.collection('categories').insertMany(catDocs);
      console.log('Categories created');
    }

    // Create sample products if don't exist
    const prodCount = await db.collection('products').countDocuments();
    if (prodCount === 0) {
      const categories = await db.collection('categories').find({}).toArray();
      const categoryMap = {};
      categories.forEach((cat, idx) => {
        categoryMap[idx + 1] = cat._id;
      });

      const products = [
        { name: 'Apple iPhone 15 (128 GB)', description: 'Latest A16 chip, Super Retina display.', price: 72999, image_url: 'https://picsum.photos/seed/phone1/400/400', category_id: categoryMap[1], stock: 40 },
        { name: 'Samsung Galaxy S24 Ultra', description: '200MP camera, S Pen included.', price: 124999, image_url: 'https://picsum.photos/seed/phone2/400/400', category_id: categoryMap[1], stock: 25 },
        { name: 'Noise Cancelling Headphones', description: '40h battery, premium comfort.', price: 8999, image_url: 'https://picsum.photos/seed/hp1/400/400', category_id: categoryMap[1], stock: 100 },
        { name: "Men's Slim Fit Shirt", description: 'Cotton blend, office casual.', price: 799, image_url: 'https://picsum.photos/seed/shirt1/400/400', category_id: categoryMap[2], stock: 200 },
        { name: 'Running Shoes', description: 'Lightweight mesh, cushioned sole.', price: 3499, image_url: 'https://picsum.photos/seed/shoe1/400/400', category_id: categoryMap[2], stock: 150 },
        { name: 'Stainless Steel Cookware Set', description: '5-piece induction friendly.', price: 2999, image_url: 'https://picsum.photos/seed/cook1/400/400', category_id: categoryMap[3], stock: 60 },
        { name: 'LED Table Lamp', description: 'Warm white, touch dimmer.', price: 1299, image_url: 'https://picsum.photos/seed/lamp1/400/400', category_id: categoryMap[3], stock: 80 },
        { name: 'Front Load Washing Machine', description: '8 kg, inverter motor.', price: 28990, image_url: 'https://picsum.photos/seed/wm1/400/400', category_id: categoryMap[4], stock: 15 },
        { name: 'Air Fryer 5L', description: 'Digital panel, 8 presets.', price: 5999, image_url: 'https://picsum.photos/seed/af1/400/400', category_id: categoryMap[4], stock: 45 },
        { name: 'JavaScript: The Good Parts', description: 'Classic reference for JS developers.', price: 499, image_url: 'https://picsum.photos/seed/book1/400/400', category_id: categoryMap[5], stock: 300 }
      ];

      await db.collection('products').insertMany(products);
      console.log('Sample products created');
    }
  } catch (error) {
    console.error('Error initializing data:', error);
  }
}

function getDb() {
  if (!db) {
    throw new Error('Database not initialized. Call connectDb first.');
  }
  return db;
}

async function closeDb() {
  if (client) {
    await client.close();
  }
}

module.exports = { connectDb, getDb, closeDb, ObjectId };
