# Object-oriented index and login pages

Express still loads the routers in `server.js`. Each router creates controller
objects and calls their methods when a request arrives.

| Request | Controller method | Result |
| --- | --- | --- |
| `GET /` | `IndexController.show()` | Loads search results and renders `views/index.pug`. |
| `GET /api/salons` | `IndexController.listSalons()` | Returns the public salon listings as JSON. |
| `GET /login` | `LoginController.show()` | Renders `views/login.pug`. |
| `POST /login` | `LoginController.authenticate()` | Checks credentials and creates the login session. |
| `GET /admin/login` | `LoginController.show()` | Renders the administrator login using a separate controller instance. |
| `POST /admin/login` | `LoginController.authenticate()` | Accepts administrator accounts only. |
| `POST /logout` | `LoginController.logout()` | Ends the session and redirects to the appropriate page. |

## Where to make changes

- `controllers/index-controller.js` owns homepage loading, filtering and rendering.
- `controllers/login-controller.js` owns login rendering, authentication and logout.
- `routes/discovery.js` and `routes/auth.js` connect URLs to controller methods.

The constructors receive dependencies such as `getPool` and `geocodeLocation`.
Those dependencies belong to the controller object and methods access them
through `this`. Requests, users and sessions stay local to each method call.

For example, the homepage route now calls a method on an `IndexController` object:

```javascript
const controller = new IndexController(options);
router.get("/", controller.show.bind(controller));
```

`bind(controller)` preserves `this` when Express invokes the method. Public and
administrator login use the same class with different portal settings, so their
allowed roles and templates remain separate. The existing URLs, templates,
database schema and session rules continue to work as before.
