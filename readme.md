
# Digital Wallet API

A RESTful Digital Wallet API built using Node.js, Express.js, and MongoDB. It supports user authentication, wallet management, transactions, multi-currency transfers, daily transaction limits, and fraud detection.

## Features

- **Authentication:** User registration, login, and JWT-based authentication.
- **Wallet Management:** Automatic wallet creation and balance management.
- **Transactions:** Deposit, withdrawal, and wallet-to-wallet transfers.
- **Transaction History:** View credit and debit transactions.
- **Multi-Currency Support:** Supports INR, USD, EUR, and GBP with exchange-rate conversion.
- **Daily Transaction Limit:** Enforces a ₹1,00,000 daily outgoing limit per wallet, calculated using INR equivalent.
- **Fraud Detection:** Detects repeated high-value outgoing transactions within a short time window.
- **Rate Limiting:** Applies API request limits to authenticated users.
- **Input Validation:** Validates incoming request data.
- **Security:** Uses JWT authentication, password hashing, and Helmet security headers.
- **Idempotency:** Prevents duplicate transaction processing for supported operations.

## Tech Stack

- Node.js
- Express.js
- MongoDB
- Mongoose
- JSON Web Token (JWT)
- bcrypt
- Decimal.js
- Express Rate Limit
- Helmet
- Frankfurter Exchange Rates API

## Prerequisites

- Node.js
- npm
- MongoDB

## Installation

Clone the repository:

```bash
git clone <YOUR_GITHUB_REPOSITORY_URL>
```

Navigate to the project directory:

```bash
cd <PROJECT_FOLDER>
```

Install dependencies:

```bash
npm install
```

Create a `.env` file in the root directory and configure the required environment variables.

Start the application:

```bash
npm run dev
```

Use the start command configured in `package.json` if it differs.

## API Functionality

The API provides endpoints for:

- User registration and login
- Authenticated user details
- Wallet details and balance
- Deposits and withdrawals
- Transfers between wallets
- Transaction history

Refer to the source code for the exact routes and request parameters.

## Transaction Rules

- Each user has a unique wallet.
- Deposits do not count towards the daily outgoing limit.
- Withdrawals and transfers count towards the daily outgoing limit.
- The daily outgoing limit is ₹1,00,000 per wallet, calculated in INR equivalent.
- High-value transaction activity is checked for suspicious patterns.
- Exchange-rate information is stored with applicable currency-conversion transactions.

## Demo

**Demo Video:** [drive.google.com/file/d/1cOYgKTOghZpQKq-CbVz5PZKfBobyj09-/view?usp=sharing](https://drive.google.com/file/d/1cOYgKTOghZpQKq-CbVz5PZKfBobyj09-/view?usp=sharing)

## Author

Shivam Sharma
