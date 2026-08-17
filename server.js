// server.js

const express = require('express');
const session = require('express-session');
const bcrypt = require('bcrypt');
const path = require('path');

const app = express();
const port = 3000;

// --- In-memory "database" ---
// In a real app, this would be a proper database (e.g., PostgreSQL, MongoDB)
let users = []; // Stores { id, username, hashedPassword }

// --- Middleware ---
app.use(express.urlencoded({ extended: true })); // Parse URL-encoded bodies
app.use(express.json()); // Parse JSON bodies
app.set('view engine', 'ejs'); // Set EJS as the templating engine
app.set('views', path.join(__dirname, 'views')); // Specify the directory for EJS templates

// Session middleware for managing user login state
app.use(session({
    secret: 'your_super_secret_key_change_this', // Change this to a strong, random string
    resave: false,
    saveUninitialized: true,
    cookie: { secure: false } // Set to true if using HTTPS
}));

// --- Helper function to check if user is logged in ---
function isAuthenticated(req, res, next) {
    if (req.session.user) {
        return next();
    }
    res.redirect('/login'); // Redirect to login if not authenticated
}

// --- Routes ---

// Home page (requires authentication)
app.get('/', isAuthenticated, (req, res) => {
    res.render('home', { username: req.session.user.username });
});

// Sign-up page
app.get('/signup', (req, res) => {
    res.render('signup');
});

// Handle sign-up form submission
app.post('/signup', async (req, res) => {
    const { username, password } = req.body;

    // Basic validation
    if (!username || !password) {
        return res.send('Username and password are required.');
    }

    // Check if username already exists
    const existingUser = users.find(user => user.username === username);
    if (existingUser) {
        return res.send('Username already taken.');
    }

    try {
        const saltRounds = 10; // Number of salt rounds for bcrypt
        const hashedPassword = await bcrypt.hash(password, saltRounds);

        const newUser = {
            id: Date.now(), // Simple unique ID
            username: username,
            hashedPassword: hashedPassword
        };
        users.push(newUser);
        console.log('User registered:', newUser.username);
        res.redirect('/login'); // Redirect to login after successful signup
    } catch (error) {
        console.error('Error during signup:', error);
        res.status(500).send('Error during registration.');
    }
});

// Login page
app.get('/login', (req, res) => {
    res.render('login');
});

// Handle login form submission
app.post('/login', async (req, res) => {
    const { username, password } = req.body;

    const user = users.find(user => user.username === username);

    if (!user) {
        return res.send('Invalid username or password.');
    }

    try {
        const match = await bcrypt.compare(password, user.hashedPassword);

        if (match) {
            // Login successful, create session
            req.session.user = { id: user.id, username: user.username };
            console.log('User logged in:', user.username);
            res.redirect('/'); // Redirect to home page
        } else {
            res.send('Invalid username or password.');
        }
    } catch (error) {
        console.error('Error during login:', error);
        res.status(500).send('Error during login.');
    }
});

// Logout route
app.post('/logout', (req, res) => {
    req.session.destroy((err) => {
        if (err) {
            console.error('Error destroying session:', err);
            return res.status(500).send('Could not log out.');
        }
        console.log('User logged out.');
        res.redirect('/login'); // Redirect to login page after logout
    });
});

// --- Start Server ---
app.listen(port, () => {
    console.log(`Server running at http://localhost:${port}`);
});
