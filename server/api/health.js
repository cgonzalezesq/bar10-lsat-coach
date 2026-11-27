import { getHandler } from "./_handler.js";
export default (req, res) => getHandler()(req, res, "/health");
