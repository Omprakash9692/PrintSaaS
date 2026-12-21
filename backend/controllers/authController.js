import User from "../models/User.js";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import jwt from "jsonwebtoken";

export const register = async (req,res) => {
    try{
        const {shopName, ownerName, email, password} = req.body;

        if(!shopName || !ownerName || !email || !password){
            return res.status(400).json({message:"Please fill all the fields"});
        }

        const existingUser = await User.findOne({email});

        if(existingUser){
            return res.status(400).json({
                message:"User already exists"
            })
        }

        const hashedPassword = await bcrypt.hash(password,10);

        const shopCode = crypto.randomBytes(4).toString("hex").toUpperCase();

        const user = await User.create({
            shopName,
            ownerName,
            email,
            password: hashedPassword,
            shopCode,
            role: "SHOP_OWNER",
            status: "ACTIVE"
        });

        return res.status(201).json({
            message:"Shop registered successfully",
            shop:{
                id:user._id,
                shopName:user.shopName,
                ownerName:user.ownerName,
                email:user.email,
                shopCode:user.shopCode,
                role:user.role,
                status:user.status
            }
        });
    } catch (error) {
        console.error(error);
        return res.status(500).json({message:"Internal server error"});
    }
}

export const login = async (req,res)=>{
    try{
        const {email, password} = req.body;

        if(!email || !password){
            return res.status(400).json({message:"Please fill all the fields"});
        }

        const user = await User.findOne({email});

        if(!user){
            return res.status(400).json({message:"Invalid credentials"});
        }

        const isMatch = await bcrypt.compare(password, user.password);

        if(!isMatch){
            return res.status(400).json({message:"Invalid credentials"});
        }

        if (user.status === "SUSPENDED") {
            return res.status(403).json({
                message: `Your shop account is suspended${user.suspensionReason ? `: ${user.suspensionReason}` : ""}. Please contact support.`
            });
        }

        if (user.status === "REJECTED") {
            return res.status(403).json({
                message: "Your shop registration was rejected. Please contact support."
            });
        }

        user.lastLoginAt = new Date();
        await user.save();

        const role = user.role || "SHOP_OWNER";
        const token = jwt.sign(
            { id: user._id, shopCode: user.shopCode || null, role, email: user.email },
            process.env.JWT_SECRET,
            { expiresIn: "1d" }
        );

        return res.status(200).json({
            message:"Login successful",
            token,
            shop: {
                id: user._id,
                shopName: user.shopName,
                ownerName: user.ownerName,
                email: user.email,
                shopCode: user.shopCode,
                role,
                status: user.status || "ACTIVE"
            }
        });
    } catch (error) {
        console.error(error);
        return res.status(500).json({message:"Internal server error"});
    }
}