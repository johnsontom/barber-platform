"use strict";

const FavouritesController = require("../controllers/favourites-controller");

/** Application mounts this router; its GET and POST handlers are class methods. */
function createFavouritesRouter(options) {
  return new FavouritesController(options).router;
}

module.exports = createFavouritesRouter;
