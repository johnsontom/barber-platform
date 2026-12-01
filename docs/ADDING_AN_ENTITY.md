# Learn by adding FavouriteSalon

This example adds a customer's personal salon shortlist. It has one entity,
one repository, one controller, and one page. You can see the result immediately:
save a salon, open your favourites, and remove it again.

## Try the finished feature

1. Open `http://localhost:3000` and log in with a customer account.
2. Open any available salon's profile and click **Save to favourites**.
3. You arrive at **My favourite salons**, where that salon appears.
4. Click **View salon** to revisit it, or **Remove from favourites** to remove it.

Your dashboard also has a **My Favourite Salons** link. Saving the same salon
twice keeps one record. Each customer sees their own shortlist.

## 1. Decide what one object represents

One `FavouriteSalon` means **one customer has saved one salon**. Its fields are:

| Field | Meaning |
| --- | --- |
| `customer_id` | The customer who saved the salon. |
| `salon_id` | The saved salon. |
| `created_at` | When it was first saved. |

The pair `(customer_id, salon_id)` is its primary key. The database prevents the
same customer-salon pair from being inserted twice. Foreign keys connect these
IDs to existing users and salons.

See [the table migration](../database/migrations/014_favourite_salons.sql).
The same definition is in `database/schema.sql` for a new database.

## 2. Describe the entity in a class

[FavouriteSalon](../models/salons/favourite-salon.js) extends the shared `Entity`
class. It declares its table, key, and columns, and adds an ownership method.

```javascript
const favourite = new FavouriteSalon({
  customer_id: 42,
  salon_id: 7
});

favourite.belongsToCustomer(42); // true
favourite.belongsToCustomer(99); // false
```

These IDs illustrate the object shape. In the application, the customer ID comes
from the signed-in session and the salon ID comes from the URL.

`new FavouriteSalon(...)` creates an object in memory. It does not save anything
to MySQL. The repository performs that step.

Register the class in [models/index.js](../models/index.js), including the
`favourite_salons: FavouriteSalon` table mapping. This lets database reads return
instances of the correct class. `models/schema-map.json` records the same schema
for navigation.

## 3. Put storage operations in a repository

[FavouriteSalonRepository](../repositories/favourite-salon-repository.js) extends
`EntityRepository` and owns the SQL:

- `save(favourite)` inserts the relationship, accepting only an active salon in an enabled category.
- `listForCustomer(customerId)` loads that customer's publicly available saved salons.
- `remove(favourite)` deletes the matching customer-salon pair.
- Inherited `findById({ customer_id, salon_id })` reads one entity by its composite key.

The list query joins salon details so the page can show a name, city, and image.
The result is still a `FavouriteSalon` entity with those additional display fields.
Query values use `?` placeholders instead of being joined into SQL strings.

## 4. Connect HTTP requests to controller methods

[FavouritesController](../controllers/favourites-controller.js) receives the
repository in its constructor. Its URL map contains:

```javascript
this.router.get("/favourites", requireLogin, this.requireCustomer, this.list);
this.router.post("/salons/:id/favourite", ...writes, this.save);
this.router.post("/salons/:id/favourite/remove", ...writes, this.remove);
```

GET reads and displays a page. POST changes the saved favourites. The `writes`
middleware requires a customer account, checks the form token, and limits rapid
submissions. The constructor binds methods so Express keeps their `this` value.

The `save()` method creates an entity from the current session and URL, calls
the repository, and redirects the browser to `/favourites`. A submitted
`customer_id` cannot change whose shortlist is updated.

[routes/favourites.js](../routes/favourites.js) returns the controller's router.
`Application.registerRoutes()` then attaches it to Express:

```javascript
app.use(createFavouritesRouter({ getPool }));
```

`app.use()` attaches the feature. The `router.get()` and `router.post()` lines
inside its controller choose which method handles each request.

## 5. Follow one save request

```mermaid
flowchart LR
  B[Save button] -->|POST| C[FavouritesController.save]
  C -->|FavouriteSalon object| R[FavouriteSalonRepository.save]
  R -->|INSERT| D[(MySQL)]
  C -->|303 redirect| G[GET /favourites]
  G --> L[FavouritesController.list]
  L --> V[favourites.pug]
```

The save form is on [salon-details.pug](../views/salon-details.pug). The redirected
GET loads entities and renders [favourites.pug](../views/favourites.pug). The
saved row survives page reloads because it lives in MySQL.

## Files and checks

| Responsibility | File |
| --- | --- |
| Table | `database/migrations/014_favourite_salons.sql` |
| Object and behaviour | `models/salons/favourite-salon.js` |
| SQL operations | `repositories/favourite-salon-repository.js` |
| GET and POST handlers | `controllers/favourites-controller.js` |
| Express router factory | `routes/favourites.js` |
| Router mount | `app/application.js` |
| Save/remove button | `views/salon-details.pug` |
| Saved list | `views/favourites.pug` |
| Behaviour tests | `test/favourites.test.js` |
| Real persistence tests | `test/favourites.integration.js` |

The table has been applied to the local database. For another existing database,
run `npm.cmd run db:migrate:favourites`. The complete migration command also
includes it. Run `npm.cmd run test:favourites:mysql` to see persistence, duplicate
prevention, and customer isolation checked against an isolated MySQL test database.

For a first small edit, change the page's empty-state message in
`views/favourites.pug` and refresh. Then inspect `FavouritesController.save()` to
follow the first change that actually writes data.
