import { config } from '../app.js';
import { MongoClient } from 'mongodb';
import mysql from 'mysql2/promise';
import { loggerService } from './../services/logger.service.js';

/**
 * @function initDbConnection
 * @description Establishes a connection to the MongoDB database and reuses it for subsequent requests.
 * @returns {Promise<MongoClient>} The MongoDB client.
 */
export let db = null;
export let dbType = '';

const retryInterval = 5000;


export const initDbConnection = async (config) => {
    if (db) {
        return db;
    }

    dbType = config.type;

    try {
        switch (config.type) {
            case 'mongodb':
                return await initMongoDbConnection({
                    host: config.host,
                    user: config.user,
                    password: config.password,
                    database: config.database,
                    port: config.port,
                    connectionArgs: config.connectionArgs
                });

            case 'mysql':
                return await initMysqlConnection({
                    host: config.host,
                    user: config.user,
                    password: config.password,
                    database: config.database,
                    connectionLimit: config.connectionLimit,
                    queueLimit: config.queueLimit,
                    allowPublicKeyRetrieval: config.allowPublicKeyRetrieval
                });

            default:
                throw new Error('Unsupported database type: ' + config.type);
        }
    } catch (error) {
        loggerService.error('Error initializing database connection: ' + error.message);
        throw error;
    }
}

/**
 * Initialises a connection to MongoDB.
 * 
 * @param {Object} config - MongoDB connection configuration.
 * @param {string} config.host - MongoDB host
 * @param {string} config.user - MongoDB user
 * @param {string} config.password - MongoDB password
 * @param {string} config.database - MongoDB database name
 * @param {number} config.port - MongoDB port
 * @param {Object} [connectionArgs={}] - Additional connection options.
 * @returns {Promise<MongoClient>} The MongoDB client.
 */
const initMongoDbConnection = async ({ host, user, password, database, port = 27017, connectionArgs = {} }) => {
    try {
        loggerService.info('Connecting to mongo..');
        const connectionUrl = `mongodb://${user}:${encodeURIComponent(password)}@${host}:${port}/${database}`;
        loggerService.info(`MongoDB connection URL: ${connectionUrl}`);
        const dbClient = await MongoClient.connect(connectionUrl, connectionArgs);
        db = dbClient.db();

        loggerService.info('MongoDB connected successfully');
        return db;
    } catch (err) {
        loggerService.error('MongoDB connection error: ' + err);
        throw err;
    }
}

/**
 * Initialises a connection to MySQL.
 * 
 * @param {object} config - MySQL connection configuration.
 * @param {string} config.host - MySQL host.
 * @param {string} config.user - MySQL user.
 * @param {string} config.password - MySQL password.
 * @param {string} config.database - MySQL database name.
 * @param {number} [config.connectionLimit=10] - Maximum number of connections in the pool.
 * @param {number} [config.queueLimit=20] - Maximum number of queued connection requests.
 * @param {boolean} [config.allowPublicKeyRetrieval=false] - Let the driver fetch the server's RSA key over a non-TLS connection, which caching_sha2_password needs for a user's first login after MySQL starts. Only enable it where the network to MySQL is private.
 * @returns {Promise<mysql.Pool>} The MySQL connection pool.
 */
const initMysqlConnection = async ({ host, user, password, database, connectionLimit = 10, queueLimit = 20, maxRetries = 5, allowPublicKeyRetrieval = false }) => {
    if (db) return db;

    let retries = 0;

    while (retries < maxRetries) {
        try {
            await assertDbExists({
                host,
                user,
                password,
                database,
                allowPublicKeyRetrieval
            });

            loggerService.info('Establishing new MySQL pool...');
            db = await mysql.createPool({
                host: host,
                user: user,
                password: password,
                database: database,
                waitForConnections: true,
                connectionLimit: connectionLimit,
                queueLimit: queueLimit,
                enableKeepAlive: true,
                keepAliveInitialDelay: 0,
                allowPublicKeyRetrieval: allowPublicKeyRetrieval
            });

            // Manual keep alives every 1 minute
            setInterval(async () => {
                try {
                    await db.query('SELECT 1');
                } catch (error) {
                    loggerService.error('MySQL keep-alive query failed: ' + error.message);
                    db = null;
                    retries = 0;
                }
            }, 60000);

            loggerService.info('MySQL pool established successfully');
            return db;

        } catch (error) {
            loggerService.error(`MySQL connection attempt ${retries + 1} failed: ${error.message}`);
            retries++;

            if (retries >= maxRetries) {
                loggerService.error('Max retries reached. Could not connect to MySQL.');
                throw new Error('Could not connect to the database after multiple attempts');
            }

            await new Promise(resolve => setTimeout(resolve, retryInterval));
        }
    }
}

/**
 * Assert SQL database exists before connecting
 *  
 * @description Ensures the target database exists before creating a connection pool.
 * 
 * @param {Object} config - Configuration object.
 * @param {string} config.host - MySQL host.
 * @param {string} config.user - MySQL user.
 * @param {string} config.password - MySQL password.
 * @param {string} config.database - MySQL database name.
 * @param {boolean} config.allowPublicKeyRetrieval - Let the driver fetch the server's RSA key over a non-TLS connection.
 * @returns {Promise<void>}
 */
const assertDbExists = async ({ host, user, password, database, allowPublicKeyRetrieval }) => {
    loggerService.info(`[assertDbExists] Attempting to connect to MySQL on host ${host} as ${user}`);
    loggerService.info(`[assertDbExists] Target DB: ${database}`);

    // Validate inputs
    if (!database || !host || !user || !password) {
        loggerService.error('[assertDbExists] Missing required variables: database, host, user, or password');
        throw new Error('Missing required variables for DB connection');
    }

    try {
        const connection = await mysql.createConnection({ host, user, password, allowPublicKeyRetrieval });

        loggerService.info(`[assertDbExists] Connected to MySQL, asserting database '${database}'`);
        const [result] = await connection.query(`CREATE DATABASE IF NOT EXISTS \`${database}\``);
        await connection.end();
    } catch (error) {
        loggerService.error('[assertDbExists] ❌ Error asserting database existence');
        loggerService.error(error.stack || error.message || error);
        throw error;
    }
};

/**
 * Check connection (healtcheck)
 */
export const checkConnection = async () => {
    if (!db) {
        throw new Error('Database connection not initialized');
    }

    try {
        //await db.command({ ping: 1 });
        return true;
    } catch (error) {
        throw error;
    }
}

/**
 * Drop databases data
 */
export const dropDatabaseData = async () => {
    if (!db) {
        throw new Error('Database connection not initialized');
    }

    try {
        if (dbType === 'mongodb') {
            await db.dropDatabase();
        } else if (dbType === 'mysql') {
            await resetMysqlDb();
        }
    } catch (error) {
        console.error('Error dropping database data: ' + error.message);
    }
}

/**
 * Reset mongoDb database (for tests)
 */
export const resetMongoDb = async () => {
    if (!db) {
        throw new Error('Database connection not initialized');
    }

    if (config.environment !== 'test') {
        throw new Error('Cannot reset mongo database outside of test mode!');
    }

    try {
        const collections = await db.collections();
        for (const collection of collections) {
            await collection.deleteMany({});
        }
        console.log('MongoDB database reset successfully');
    } catch (error) {
        console.error('Error resetting MongoDB database: ' + error.message);
        throw error;
    }
}

/**
 * Reset mysql database (for tests)
 */
export const resetMysqlDb = async () => {
    if (!db) {
        throw new Error('Database connection not initialized');
    }

    if (config.environment !== 'test' && config.environment !== 'development') {
        throw new Error('Cannot reset mysql database outside of test or development mode!');
    }

    try {
        const [tables] = await db.query("SHOW TABLES");

        // Disable foreign key checks to allow truncating tables with dependencies
        await db.query("SET FOREIGN_KEY_CHECKS = 0");

        for (const row of tables) {
            const tableName = Object.values(row)[0];
            await db.query(`DROP TABLE \`${tableName}\``);
        }

        // Re-enable foreign key checks
        await db.query("SET FOREIGN_KEY_CHECKS = 1");

        console.log('MySQL database reset successfully');
    } catch (error) {
        console.error('Error resetting MySQL database: ' + error.message);
        throw error;
    }
}

/**
 * Reset all MySQL tables (truncate all tables, keeps structure)
 */
export const resetAllMysqlTables = async () => {
    if (!db) {
        throw new Error('Database connection not initialized');
    }

    if (config.environment !== 'test' && config.environment !== 'development') {
        throw new Error('Cannot reset MySQL database outside of test or development mode!');
    }

    try {
        // Get all table names
        const [tables] = await db.query("SHOW TABLES");

        if (!tables.length) {
            console.log('No tables found to reset.');
            return;
        }

        // Disable foreign key checks to avoid errors
        await db.query("SET FOREIGN_KEY_CHECKS = 0");

        // Truncate each table
        for (const row of tables) {
            const tableName = Object.values(row)[0];
            await db.query(`TRUNCATE TABLE \`${tableName}\``);
        }

        // Re-enable foreign key checks
        await db.query("SET FOREIGN_KEY_CHECKS = 1");

        loggerService.info('All MySQL tables reset successfully');
    } catch (error) {
        loggerService.error('Error resetting MySQL tables: ' + error.message);
        throw error;
    }
}
