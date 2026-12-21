/**
 * Role-Based Access Control (RBAC) Middleware
 * Enforces allowed roles on every protected backend endpoint.
 */
export const requireRole = (allowedRoles = []) => {
    const roles = Array.isArray(allowedRoles) ? allowedRoles : [allowedRoles];

    return (req, res, next) => {
        if (!req.user) {
            return res.status(401).json({
                message: "Authentication required"
            });
        }

        const userRole = req.user.role || "SHOP_OWNER";

        if (!roles.includes(userRole)) {
            return res.status(403).json({
                message: "Forbidden: Insufficient privileges for this resource"
            });
        }

        next();
    };
};

export const requireShopOwner = requireRole(["SHOP_OWNER"]);
export const requirePlatformAdmin = requireRole(["PLATFORM_ADMIN"]);
export const requireAnyAdmin = requireRole(["PLATFORM_ADMIN", "SUPPORT_ADMIN"]);
