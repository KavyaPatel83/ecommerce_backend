# ShopKart E-Commerce Backend

Express.js REST API backend for ShopKart e-commerce platform with MongoDB database.

## Features

- User authentication and session management
- Product catalog management
- Shopping cart operations
- Order management
- Admin dashboard and analytics
- Real-time inventory tracking

## Tech Stack

- **Runtime**: Node.js
- **Framework**: Express.js
- **Database**: MongoDB
- **Authentication**: bcryptjs, express-session
- **Session Store**: MongoDB (connect-mongo)

## Installation

1. Clone the repository
2. Install dependencies:
   ```bash
   npm install
   ```

3. Ensure MongoDB is running locally on port 27017
4. Start the server:
   ```bash
   npm start
   ```

The server will run on `http://localhost:3000`

## Environment Variables

Create a `.env` file with these variables:

```
PORT=3000
MONGO_URL=mongodb://localhost:27017
MONGO_DB_NAME=shopkart_db
SESSION_SECRET=your-secret-key
```

## API Endpoints

### Authentication
- `POST /api/register` - Register new user
- `POST /api/login` - Login user
- `GET /api/me` - Get current user info

### Products
- `GET /api/products` - Get all products
- `GET /api/products/:id` - Get product details

### Cart
- `GET /api/cart` - Get user's cart
- `POST /api/cart` - Add to cart
- `PATCH /api/cart/:productId` - Update quantity
- `DELETE /api/cart/:productId` - Remove from cart

### Orders
- `GET /api/orders` - Get user's orders
- `POST /api/orders` - Create new order

### Admin
- `GET /api/admin/stats` - Get dashboard statistics
- `GET /api/admin/orders` - Get all orders

## Database

MongoDB database with collections:
- `users` - User accounts
- `products` - Product catalog
- `categories` - Product categories
- `cart_items` - Shopping carts
- `orders` - Order history
- `order_items` - Order line items
- `sessions` - Express sessions

## License

MIT
