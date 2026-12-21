import jwt from "jsonwebtoken";
import User from "../models/User.js";

export const protect = async (req, res, next) => {
    try {
        const authHeader = req.headers.authorization;

        if (!authHeader || !authHeader.startsWith("Bearer ")) {
            return res.status(401).json({
                message: "Not authorized"
            });
        }

        const token = authHeader.split(" ")[1];
        const decoded = jwt.verify(token, process.env.JWT_SECRET);

        // Hydrate role and status from token; verify against DB if present
        req.user = {
            id: decoded.id,
            shopCode: decoded.shopCode || null,
            role: decoded.role || "SHOP_OWNER",
            email: decoded.email || null
        };

        // Best-effort check for account suspension on authenticated requests
        if (decoded.id) {
            const dbUser = await User.findById(decoded.id, { role: 1, status: 1, email: 1, shopCode: 1 }).lean();
            if (dbUser) {
                req.user.role = dbUser.role || "SHOP_OWNER";
                req.user.status = dbUser.status || "ACTIVE";
                req.user.email = dbUser.email;
                if (dbUser.shopCode) {
                    req.user.shopCode = dbUser.shopCode;
                }
                if (dbUser.status === "SUSPENDED") {
                    return res.status(403).json({
                        message: "Account is suspended. Please contact platform support."
                    });
                }
            }
        }

        next();
    } catch (error) {
        return res.status(401).json({ message: "Not authorized" });
    }
};
