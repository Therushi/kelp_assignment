const fs = require("fs");
const { Pool } = require("pg");
require("dotenv").config();

const pool = new Pool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
});

// function to set value in nested object (like name.firstName)
function makeNestedObject(obj, path, value) {
  const keys = path.split(".");
  let current = obj;
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (i === keys.length - 1) {
      current[k] = value;
    } else {
      if (!current[k]) current[k] = {};
      current = current[k];
    }
  }
}

// function to parse csv line with quotes
function parseCSVLine(line) {
  const arr = [];
  let current = "";
  let insideQuotes = false;
  for (let ch of line) {
    if (ch === '"') {
      insideQuotes = !insideQuotes;
    } else if (ch === "," && !insideQuotes) {
      arr.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  arr.push(current.trim());
  return arr;
}

// read csv file and convert to json
function csvToJson(filePath) {
  const file = fs.readFileSync(filePath, "utf8").trim();
  const lines = file.split("\n");
  const headers = parseCSVLine(lines[0]);

  const output = [];
  for (let i = 1; i < lines.length; i++) {
    const values = parseCSVLine(lines[i]);
    const obj = {};
    headers.forEach((h, idx) => {
      makeNestedObject(obj, h, values[idx] || "");
    });
    output.push(obj);
  }
  return output;
}

async function main() {
  const data = csvToJson(process.env.CSV_FILE_PATH);

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    for (let u of data) {
      const fullName = `${u.name.firstName} ${u.name.lastName}`.trim();
      const age = parseInt(u.age);

      const address = u.address || null;

      // take other fields into additional_info
      const info = { ...u };
      delete info.name;
      delete info.age;
      delete info.address;

      await client.query(
        `INSERT INTO users (name, age, address, additional_info) VALUES ($1,$2,$3,$4)`,
        [
          fullName,
          age,
          address ? JSON.stringify(address) : null,
          Object.keys(info).length ? JSON.stringify(info) : null,
        ]
      );
    }

    await client.query("COMMIT");

    // calculate age distribution
    const res = await client.query(`SELECT age FROM users`);
    let groups = { "<20": 0, "20-40": 0, "40-60": 0, ">60": 0 };
    res.rows.forEach((r) => {
      if (r.age < 20) groups["<20"]++;
      else if (r.age <= 40) groups["20-40"]++;
      else if (r.age <= 60) groups["40-60"]++;
      else groups[">60"]++;
    });

    console.log("Age-Group % Distribution:");
    const total = res.rows.length;
    for (let g in groups) {
      console.log(`${g}: ${((groups[g] / total) * 100).toFixed(2)}%`);
    }
  } catch (err) {
    await client.query("ROLLBACK");
    console.error(err);
  } finally {
    client.release();
  }
}

main();
