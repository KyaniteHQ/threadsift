import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";

import { it } from "vitest";

import { rescansOf, sortedReadsOf } from "./statement-plans.ts";

const inShelves = (list: string) =>
  `select id, (select count(*) from books as kept where kept.shelf_id = shelves.id and not exists (select 1 from json_each(${list}) as built where built.value = kept.id)) from shelves`;

const loansIn = (state: string) =>
  `select id, (select count(*) from loans where book_id = books.id and state = '${state}') from books`;

const missing = (condition: string) =>
  `select id from books where not exists (select 1 from shelves as held, json_each(held.name) as built where held.id = ${condition} and built.value = books.id)`;

function shelves() {
  const database = new DatabaseSync(":memory:");

  database.exec(`
    create table shelves (id integer primary key, name text);
    create table settings (id integer primary key, chosen text not null, check("id" = 1));
    create table books (id integer primary key, shelf_id integer, title text);
    create index books_shelf on books (shelf_id);
    create table loans (id integer primary key, book_id integer, state text);
  `);

  return database;
}

it("refuses a statement that reads a list or a table again for every row", () => {
  using database = shelves();

  for (const [statement, advice] of [
    [
      "select id from books where not exists (select 1 from json_each((select chosen from settings where id = 1)) as chosen where chosen.value = books.id)",
      "builds the whole list again",
    ],
    [
      "select id, (select count(*) from books where shelf_id = shelves.id and id in (select value from json_each('[1, 2]'))) from shelves",
      "goes through this whole IN list",
    ],
    [
      "delete from books where not exists (select 1 from loans as lent where lent.book_id = books.id)",
      "SCAN lent: this subquery reads the whole table",
    ],
    [
      "select id from books where exists (select 1 from loans where book_id < books.id)",
      "SCAN loans EXISTS: this subquery reads the whole table",
    ],
    [
      "select id, (select count(*) from loans where book_id = books.id) from books",
      "SCAN loans: this subquery reads the whole table",
    ],
    [
      "select id from books order by (select count(*) from loans where book_id = books.id)",
      "SCAN loans: this subquery reads the whole table",
    ],
    [
      "update books set title = 'lent' where id in (select book_id from loans where shelf_id = books.shelf_id)",
      "SCAN loans: this subquery reads the whole table",
    ],
  ] as const) {
    const [found = ""] = rescansOf(database, [statement]);

    assert.ok(found.includes(advice), `${statement}: ${found}`);
  }
});

it("accepts a list built once, an index, a table of one row and a list that is only looked into", () => {
  using database = shelves();

  assert.deepEqual(
    rescansOf(database, [
      "select id from books where id not in (select value from json_each((select chosen from settings where id = 1)))",
      "select id, (select count(*) from books where shelf_id = shelves.id and +id in (select value from json_each('[1, 2]'))) from shelves",
      "delete from books where id not in (select book_id from loans where book_id is not null)",
      "delete from shelves where not exists (select 1 from books where shelf_id = shelves.id)",
      "select id from books where exists (select 1 from settings where chosen = books.title)",
      "select count(*) from books",
    ]),
    [],
  );
});

it("refuses a list that is parsed again for every pair of rows, and accepts one that each row holds", () => {
  using database = shelves();

  for (const list of [
    "shelves.name",
    "coalesce((select name from shelves as named where named.id = shelves.id), '[]')",
  ]) {
    const [found = ""] = rescansOf(database, [inShelves(list)]);

    assert.ok(found.includes("parsed again for every row"), list);
  }

  assert.deepEqual(rescansOf(database, [inShelves("kept.title")]), []);
});

it("refuses a list of another row that each row of the statement parses again", () => {
  using database = shelves();

  for (const statement of [
    missing("5"),
    "delete from books where exists (select 1 from json_each('[1, 2]') as built where built.value = books.id)",
  ]) {
    const [found = ""] = rescansOf(database, [statement]);

    assert.ok(found.includes("parsed again for every row"), statement);
  }

  assert.deepEqual(
    rescansOf(database, [
      missing("books.shelf_id"),
      "select id from books where exists (select 1 from json_each(books.title) as built where built.value = 1)",
      "select id from books where exists (select 1 from json_each('[1, 2]') as built where instr(books.title, built.value) > 0)",
    ]),
    [],
  );
});

it("judges each value of one statement, because a partial index serves only some", () => {
  using database = shelves();

  database.exec("create index late_loans on loans (book_id) where state = 'late'");

  assert.equal(rescansOf(database, [loansIn("late")]).length, 0);
  assert.equal(rescansOf(database, [loansIn("late"), loansIn("new"), loansIn("due")]).length, 1);
});

it("refuses a page that sorts what an open range finds, and accepts one that sorts a shelf", () => {
  using database = shelves();

  database.exec("create index books_title on books (title)");

  for (const where of ["title > 'a'", "id < 900", "1"]) {
    const page = `select shelf_id from books where ${where} order by shelf_id + 1 limit 50`;

    assert.equal(sortedReadsOf(database, [page]).length, 1, where);
  }

  assert.deepEqual(
    sortedReadsOf(database, [
      "select id from books where shelf_id = 1 order by title || '' limit 50",
      "select id from books order by id limit 50",
      "select id from books order by title || ''",
    ]),
    [],
  );
});
