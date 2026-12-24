
require("dotenv").config();

const express = require("express");
const cors = require("cors");
const jwt = require("jsonwebtoken");
const Stripe = require("stripe");
const {
  MongoClient,
  ServerApiVersion,
  ObjectId,
} = require("mongodb");

const app = express();
const port = process.env.PORT || 5000;


let initializationPromise;

let userCollection;
let medicineCollection;
let categoryCollection;
let cartCollection;
let advertisementCollection;
let orderCollection;

// ==================== ENVIRONMENT VARIABLES ====================

const requiredEnv = [
  "DB_USER",
  "DB_PASS",
  "ACCESS_TOKEN_SECRET",
  "STRIPE_SECRET_KEY",
];

for (const key of requiredEnv) {
  if (!process.env[key]) {
    throw new Error(`${key} is missing from environment variables`);
  }
}

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);


// ==================== MONGODB CONNECTION ====================

const uri =
  `mongodb+srv://${encodeURIComponent(process.env.DB_USER)}:` +
  `${encodeURIComponent(process.env.DB_PASS)}` +
  `@cluster0.wscwdwb.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0`;

const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  },
});


const allowedOrigins = [
  "http://localhost:5173",
  "https://medicine-selling-client-main.vercel.app",
];

app.use(
  cors({
    origin: function (origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(new Error("Not allowed by CORS"));
      }
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);

app.options("*", cors());
app.use(express.json());


// ==================== JWT MIDDLEWARE ====================

const verifyToken = (req, res, next) => {
  const authorization = req.headers.authorization;

  if (!authorization) {
    return res.status(401).send({
      message: "Unauthorized Access",
    });
  }

  const token = authorization.split(" ")[1];

  if (!token) {
    return res.status(401).send({
      message: "Unauthorized Access",
    });
  }

  jwt.verify(
    token,
    process.env.ACCESS_TOKEN_SECRET,
    (err, decoded) => {
      if (err) {
        return res.status(401).send({
          message: "Unauthorized Access",
        });
      }

      req.decoded = decoded;
      next();
    }
  );
};

// ==================== ADMIN MIDDLEWARE ====================

const verifyAdmin = async (req, res, next) => {
  try {
    const email = req.decoded.email;

    const user = await userCollection.findOne({ email });

    if (!user || user.role !== "admin") {
      return res.status(403).send({
        message: "Forbidden Access",
      });
    }

    next();
  } catch (error) {
    console.error("Admin verification error:", error.message);

    res.status(500).send({
      message: "Internal server error",
    });
  }
};

// ==================== SELLER MIDDLEWARE ====================

const verifySeller = async (req, res, next) => {
  try {
    const email = req.decoded.email;

    const user = await userCollection.findOne({ email });

    if (!user || user.role !== "seller") {
      return res.status(403).send({
        message: "Forbidden Access",
      });
    }

    next();
  } catch (error) {
    console.error("Seller verification error:", error.message);

    res.status(500).send({
      message: "Internal server error",
    });
  }
};

// ==================== INITIALIZATION ====================

async function initializeDatabaseAndRoutes() {
  await client.connect();

  const db = client.db("parmaWorld");

  userCollection = db.collection("users");
  medicineCollection = db.collection("medicine");
  categoryCollection = db.collection("category");
  cartCollection = db.collection("cart");
  advertisementCollection = db.collection("advertisements");
  orderCollection = db.collection("orders");

  console.log("MongoDB connected successfully!");

  // ==================== JWT API ====================

  app.post("/jwt", async (req, res) => {
    try {
      const user = req.body;

      if (!user || !user.email) {
        return res.status(400).send({
          message: "Email is required",
        });
      }

      const token = jwt.sign(
        { email: user.email },
        process.env.ACCESS_TOKEN_SECRET,
        { expiresIn: "1h" }
      );

      res.send({ token });
    } catch (error) {
      res.status(500).send({
        message: "Failed to generate token",
      });
    }
  });

  // ==================== USER APIs ====================

  app.get("/users/admin/:email", verifyToken, async (req, res) => {
    const email = req.params.email;

    if (email !== req.decoded.email) {
      return res.status(403).send({
        message: "Unauthorized access",
      });
    }

    const user = await userCollection.findOne({ email });

    res.send({
      admin: user?.role === "admin",
    });
  });

  app.get("/users/seller/:email", verifyToken, async (req, res) => {
    const email = req.params.email;

    if (email !== req.decoded.email) {
      return res.status(403).send({
        message: "Unauthorized access",
      });
    }

    const user = await userCollection.findOne({ email });

    res.send({
      seller: user?.role === "seller",
    });
  });

  app.get("/users", async (req, res) => {
    const result = await userCollection.find().toArray();
    res.send(result);
  });

  app.get("/users/:email", async (req, res) => {
    const email = req.params.email;

    const result = await userCollection.findOne({ email });

    res.send(result);
  });

  app.post("/users", async (req, res) => {
    const user = req.body;

    if (!user.email) {
      return res.status(400).send({
        message: "Email is required",
      });
    }

    const existingUser = await userCollection.findOne({
      email: user.email,
    });

    if (existingUser) {
      return res.status(200).send(existingUser);
    }

    const result = await userCollection.insertOne(user);

    res.status(201).send(result);
  });

  app.patch(
    "/users/:id",
    verifyToken,
    verifyAdmin,
    async (req, res) => {
      const id = req.params.id;
      const { role } = req.body;

      if (!ObjectId.isValid(id)) {
        return res.status(400).send({
          message: "Invalid user ID",
        });
      }

      const result = await userCollection.updateOne(
        { _id: new ObjectId(id) },
        { $set: { role } }
      );

      res.send(result);
    }
  );

  app.put(
    "/user/updateProfile/:email",
    verifyToken,
    async (req, res) => {
      try {
        const email = req.params.email;

        if (email !== req.decoded.email) {
          return res.status(403).send({
            message: "Unauthorized access",
          });
        }

        const { name, photo, contact, address } = req.body;

        const result = await userCollection.updateOne(
          { email },
          {
            $set: {
              name,
              photo,
              contact,
              address,
            },
          }
        );

        if (result.matchedCount === 0) {
          return res.status(404).send({
            message: "User not found",
          });
        }

        res.send({
          success: true,
          message: "Profile updated successfully",
        });
      } catch (error) {
        console.error("Profile update error:", error.message);

        res.status(500).send({
          message: "Internal server error",
        });
      }
    }
  );

  // ==================== MEDICINE APIs ====================

  app.get("/allMedicines", async (req, res) => {
    const result = await medicineCollection.find().toArray();
    res.send(result);
  });

  app.get("/allMedicine", async (req, res) => {
    const result = await medicineCollection
      .find()
      .limit(4)
      .toArray();

    res.send(result);
  });

  app.get("/medicines", async (req, res) => {
    try {
      const { category, email } = req.query;

      const query = {};

      if (category) query.category = category;
      if (email) query.email = email;

      const result = await medicineCollection
        .find(query)
        .toArray();

      res.send(result);
    } catch (error) {
      res.status(500).send({
        message: "Failed to fetch medicines",
      });
    }
  });

  app.get("/discount-products", async (req, res) => {
    try {
      const result = await medicineCollection
        .aggregate([
          {
            $match: {
              discount: { $type: "string" },
            },
          },
          {
            $addFields: {
              discount: { $toInt: "$discount" },
            },
          },
          {
            $match: {
              discount: { $gt: 0 },
            },
          },
        ])
        .toArray();

      res.send(result);
    } catch (error) {
      console.error("Discount products error:", error.message);

      res.status(500).send({
        message: "Failed to fetch discounted products",
      });
    }
  });

  app.post(
    "/medicines",
    verifyToken,
    verifySeller,
    async (req, res) => {
      const medicineData = req.body;

      const result = await medicineCollection.insertOne(
        medicineData
      );

      res.send(result);
    }
  );

  app.put(
    "/medicine/:id",
    verifyToken,
    verifySeller,
    async (req, res) => {
      const id = req.params.id;

      if (!ObjectId.isValid(id)) {
        return res.status(400).send({
          message: "Invalid medicine ID",
        });
      }

      const result = await medicineCollection.updateOne(
        { _id: new ObjectId(id) },
        { $set: req.body }
      );

      res.send(result);
    }
  );

  app.delete(
    "/medicine/:id",
    verifyToken,
    verifySeller,
    async (req, res) => {
      const id = req.params.id;

      if (!ObjectId.isValid(id)) {
        return res.status(400).send({
          message: "Invalid medicine ID",
        });
      }

      const result = await medicineCollection.deleteOne({
        _id: new ObjectId(id),
      });

      res.send(result);
    }
  );

  // ==================== CATEGORY APIs ====================

  app.get("/categories", async (req, res) => {
    const result = await categoryCollection
      .find()
      .limit(6)
      .toArray();

    res.send(result);
  });

  app.get("/category", async (req, res) => {
    const result = await categoryCollection.find().toArray();
    res.send(result);
  });

  app.post(
    "/category",
    verifyToken,
    verifyAdmin,
    async (req, res) => {
      const result = await categoryCollection.insertOne(
        req.body
      );

      res.send(result);
    }
  );

  app.put(
    "/category/:id",
    verifyToken,
    verifyAdmin,
    async (req, res) => {
      const id = req.params.id;

      if (!ObjectId.isValid(id)) {
        return res.status(400).send({
          message: "Invalid category ID",
        });
      }

      const { categoryName, companyName, categoryImage } =
        req.body;

      const result = await categoryCollection.updateOne(
        { _id: new ObjectId(id) },
        {
          $set: {
            categoryName,
            companyName,
            categoryImage,
          },
        }
      );

      res.send(result);
    }
  );

  app.delete(
    "/category/:id",
    verifyToken,
    verifyAdmin,
    async (req, res) => {
      const id = req.params.id;

      if (!ObjectId.isValid(id)) {
        return res.status(400).send({
          message: "Invalid category ID",
        });
      }

      const result = await categoryCollection.deleteOne({
        _id: new ObjectId(id),
      });

      res.send(result);
    }
  );

  // ==================== CART APIs ====================

  app.get("/cart/:email", verifyToken, async (req, res) => {
    const email = req.params.email;

    if (email !== req.decoded.email) {
      return res.status(403).send({
        message: "Unauthorized access",
      });
    }

    const result = await cartCollection
      .find({ email })
      .toArray();

    res.send(result);
  });

  app.post("/cart", verifyToken, async (req, res) => {
    const addToCart = req.body;

    if (addToCart.email !== req.decoded.email) {
      return res.status(403).send({
        message: "Unauthorized access",
      });
    }

    const result = await cartCollection.insertOne(
      addToCart
    );

    res.send(result);
  });

  app.put("/cart/:id", verifyToken, async (req, res) => {
    try {
      const id = req.params.id;
      const quantity = Number(req.body.quantity);

      if (!ObjectId.isValid(id)) {
        return res.status(400).send({
          message: "Invalid cart ID",
        });
      }

      if (!Number.isInteger(quantity) || quantity < 1) {
        return res.status(400).send({
          message: "Quantity must be at least 1",
        });
      }

      const item = await cartCollection.findOne({
        _id: new ObjectId(id),
        email: req.decoded.email,
      });

      if (!item) {
        return res.status(404).send({
          success: false,
          message: "Item not found",
        });
      }

      const totalPrice =
        parseFloat(item.price) * quantity;

      const result = await cartCollection.updateOne(
        {
          _id: new ObjectId(id),
          email: req.decoded.email,
        },
        {
          $set: {
            quantity,
            totalPrice,
          },
        }
      );

      res.send({
        success: result.modifiedCount > 0,
        message: "Quantity updated successfully",
      });
    } catch (error) {
      console.error("Cart update error:", error.message);

      res.status(500).send({
        success: false,
        message: "Server error",
      });
    }
  });

  app.delete("/cart/:id", verifyToken, async (req, res) => {
    const id = req.params.id;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        message: "Invalid cart ID",
      });
    }

    const result = await cartCollection.deleteOne({
      _id: new ObjectId(id),
      email: req.decoded.email,
    });

    res.send(result);
  });

  app.delete("/cart", verifyToken, async (req, res) => {
    const result = await cartCollection.deleteMany({
      email: req.decoded.email,
    });

    res.send(result);
  });

  // ==================== ADVERTISEMENT APIs ====================

  app.get("/advertisements", async (req, res) => {
    const result = await advertisementCollection
      .find()
      .toArray();

    res.send(result);
  });

  app.get(
    "/advertisements/:email",
    verifyToken,
    async (req, res) => {
      const email = req.params.email;

      if (email !== req.decoded.email) {
        return res.status(403).send({
          message: "Unauthorized access",
        });
      }

      const result = await advertisementCollection
        .find({ seller: email })
        .toArray();

      res.send(result);
    }
  );

  app.post(
    "/advertisements",
    verifyToken,
    verifySeller,
    async (req, res) => {
      const result = await advertisementCollection.insertOne(
        req.body
      );

      res.send(result);
    }
  );

  app.patch(
    "/advertisements/:id",
    verifyToken,
    verifyAdmin,
    async (req, res) => {
      try {
        const id = req.params.id;
        const { status } = req.body;

        if (!ObjectId.isValid(id)) {
          return res.status(400).send({
            message: "Invalid advertisement ID",
          });
        }

        const result = await advertisementCollection.updateOne(
          { _id: new ObjectId(id) },
          { $set: { status } }
        );

        if (result.matchedCount === 0) {
          return res.status(404).send({
            message: "Advertisement not found",
          });
        }

        res.send({
          success: true,
          message: "Status updated successfully",
        });
      } catch (error) {
        console.error("Advertisement update error:", error.message);

        res.status(500).send({
          message: "Internal server error",
        });
      }
    }
  );

  // ==================== ORDER APIs ====================

  app.get("/order-details-seller", async (req, res) => {
    try {
      const email = req.query.email;

      const orders = await orderCollection.find().toArray();
      const filteredOrders = [];

      for (const order of orders) {
        const filteredItems = [];

        for (const item of order.medicineItem || []) {
          if (!ObjectId.isValid(item.medicineId)) continue;

          const medicine = await medicineCollection.findOne({
            _id: new ObjectId(item.medicineId),
          });

          if (!medicine) continue;

          const updatedItem = {
            ...item,
            itemName: medicine.itemName,
            email: medicine.email,
            totalPrice:
              medicine.perUnitPrice * item.quantity,
          };

          if (medicine.email === email) {
            filteredItems.push(updatedItem);
          }
        }

        if (filteredItems.length > 0) {
          filteredOrders.push({
            ...order,
            medicineItem: filteredItems,
          });
        }
      }

      res.send(filteredOrders);
    } catch (error) {
      console.error("Seller order error:", error.message);

      res.status(500).send({
        message: "Failed to fetch orders",
      });
    }
  });

  app.get("/order-details", verifyToken, async (req, res) => {
    try {
      const email = req.query.email;

      if (email && email !== req.decoded.email) {
        return res.status(403).send({
          message: "Unauthorized access",
        });
      }

      const query = {
        buyer: req.decoded.email,
      };

      const orders = await orderCollection
        .find(query)
        .toArray();

      for (const order of orders) {
        for (const item of order.medicineItem || []) {
          if (!ObjectId.isValid(item.medicineId)) continue;

          const medicine = await medicineCollection.findOne({
            _id: new ObjectId(item.medicineId),
          });

          if (medicine) {
            item.itemName = medicine.itemName;
            item.email = medicine.email;
            item.totalPrice =
              medicine.perUnitPrice * item.quantity;
          }
        }
      }

      res.send(orders);
    } catch (error) {
      console.error("Order details error:", error.message);

      res.status(500).send({
        message: "Failed to fetch orders",
      });
    }
  });

  app.get("/orders", verifyToken, verifyAdmin, async (req, res) => {
    const result = await orderCollection.find().toArray();
    res.send(result);
  });

  app.patch(
    "/orders/:id",
    verifyToken,
    verifyAdmin,
    async (req, res) => {
      const id = req.params.id;
      const { status } = req.body;

      if (!ObjectId.isValid(id)) {
        return res.status(400).send({
          message: "Invalid order ID",
        });
      }

      const result = await orderCollection.updateOne(
        { _id: new ObjectId(id) },
        { $set: { status } }
      );

      res.send(result);
    }
  );

  // ==================== STRIPE PAYMENT INTENT ====================

  app.post("/create-payment-intent", async (req, res) => {
    try {
      const { amount } = req.body;

      if (!Number.isInteger(amount) || amount < 50) {
        return res.status(400).send({
          error: "Invalid payment amount. Minimum is 50 cents.",
        });
      }

      const paymentIntent =
        await stripe.paymentIntents.create({
          amount,
          currency: "usd",
          payment_method_types: ["card"],
        });

      res.status(200).send({
        clientSecret: paymentIntent.client_secret,
      });
    } catch (error) {
      console.error("Stripe Error:", error.message);

      res.status(500).send({
        error: error.message,
      });
    }
  });

  // ==================== SAVE ORDER AFTER PAYMENT ====================

  app.post("/orders", verifyToken, async (req, res) => {
    try {
      const {
        buyer,
        totalAmount,
        paymentStatus,
        transactionId,
        medicineItem,
        status,
      } = req.body;

      const buyerEmail =
        typeof buyer === "string" ? buyer : buyer?.email;

      if (
        !buyerEmail ||
        buyerEmail !== req.decoded.email
      ) {
        return res.status(403).send({
          success: false,
          message: "Unauthorized buyer",
        });
      }

      if (
        totalAmount == null ||
        !paymentStatus ||
        !transactionId ||
        !Array.isArray(medicineItem) ||
        medicineItem.length === 0 ||
        status === undefined
      ) {
        return res.status(400).send({
          success: false,
          message: "Missing required fields",
        });
      }

      const result = await orderCollection.insertOne({
        buyer: buyerEmail,
        totalAmount,
        paymentStatus,
        transactionId,
        medicineItem,
        status,
        orderDate: new Date(),
      });

      await cartCollection.deleteMany({
        email: buyerEmail,
      });

      res.status(201).send({
        success: true,
        orderId: result.insertedId,
      });
    } catch (error) {
      console.error("Saving order error:", error.message);

      res.status(500).send({
        success: false,
        message: "Internal server error",
      });
    }
  });

  console.log("All API routes registered successfully");
}

// ==================== WAIT FOR INITIALIZATION ====================

app.use(async (req, res, next) => {
  try {
    await initializationPromise;
    next();
  } catch (error) {
    console.error("Backend initialization failed:", error.message);

    res.status(500).send({
      success: false,
      message: "Backend initialization failed",
    });
  }
});

// Start initialization after MongoDB client is created.
initializationPromise = initializeDatabaseAndRoutes();


// Start initialization once.
initializationPromise = initializeDatabaseAndRoutes();

// ==================== HOME ROUTE ====================

app.get("/", (req, res) => {
  res.send("Hello from Medicine Selling Server..");
});

// ==================== ERROR HANDLER ====================

app.use((err, req, res, next) => {
  console.error("Server error:", err.message);

  if (res.headersSent) {
    return next(err);
  }

  res.status(500).send({
    success: false,
    message: "Internal server error",
  });
});


module.exports = app;

// ==================== LOCAL SERVER ====================

if (require.main === module) {
  app.listen(port, () => {
    console.log(`Medicine server running on port ${port}`);
  });
}
