import dotenv from "dotenv";
import dns from "node:dns/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import express from "express";
import cors from "cors";
import axios from "axios";
import nodemailer from "nodemailer";
import User from "./models/user.js";
import Trip from "./models/trip.js";

const apiDirectory = path.dirname(fileURLToPath(import.meta.url));
// Load API-local settings first, then fall back to the project-level environment file.
dotenv.config({ path: path.join(apiDirectory, ".env") });
dotenv.config({ path: path.resolve(apiDirectory, "../.env") });

const app = express();
const port = process.env.PORT || 8082;

const GOOGLE_PLACES_API_KEY = process.env.GOOGLE_PLACES_API_KEY;

// Google Places API key, set directly here instead of in .env.
// Paste a NEW key (the old one was exposed). Do not push this file to a public repo.
// const GOOGLE_PLACES_API_KEY = process.env.GOOGLE_PLACES_API_KEY;

const placesAutocompleteUrl =
  "https://places.googleapis.com/v1/places:autocomplete";

// Fields requested from Places API (New) when a place is added to a trip.
// Billing depends on the fields requested, so only ask for what is stored.
const PLACE_DETAILS_FIELDS = [
  "displayName",
  "editorialSummary",
  "formattedAddress",
  "addressComponents",
  "photos",
  "regularOpeningHours",
  "nationalPhoneNumber",
  "websiteUri",
  "location",
  "viewport",
  "types",
  "reviews",
].join(",");

app.use(cors());
app.use(express.json());

const resolveMongoUri = async (uri) => {
  if (!uri.startsWith("mongodb+srv://")) return uri;

  // Resolve the Atlas SRV record explicitly, then connect with its discovered hosts.
  const parsedUri = new URL(uri);
  const records = await dns.resolveSrv(`_mongodb._tcp.${parsedUri.hostname}`);
  if (records.length === 0) {
    throw new Error("MongoDB SRV DNS returned no hosts.");
  }

  const hosts = records
    .map(({ name, port }) => {
      const host = name.replace(/\.$/, "");
      if (!host.endsWith(".mongodb.net") || !Number.isInteger(port)) {
        throw new Error("MongoDB SRV DNS returned an invalid host.");
      }
      return `${host}:${port}`;
    })
    .join(",");
  const credentials = parsedUri.username
    ? `${parsedUri.username}:${parsedUri.password}@`
    : "";
  const options = new URLSearchParams(parsedUri.searchParams);
  if (!options.has("tls") && !options.has("ssl")) {
    options.set("tls", "true");
  }
  const query = options.toString();

  return `mongodb://${credentials}${hosts}${parsedUri.pathname}${query ? `?${query}` : ""}`;
};

const startServer = () => {
  const mongoUrl = process.env.MONGODB_URI;
  if (!mongoUrl) {
    // Keep non-database routes available; trip routes report database unavailability.
    console.error(
      "MONGODB_URI is not configured; trip endpoints will remain unavailable.",
    );
  } else {
    resolveMongoUri(mongoUrl)
      .then((connectionUri) =>
        mongoose.connect(connectionUri, { serverSelectionTimeoutMS: 10000 }),
      )
      .then(() => console.log("Connected to MongoDB"))
      .catch((error) => {
        console.error(
          "Failed to connect to MongoDB:",
          error instanceof Error ? error.message : "Unknown error",
        );
      });
  }

  if (!GOOGLE_PLACES_API_KEY || GOOGLE_PLACES_API_KEY.startsWith("PASTE_")) {
    console.error(
      "Google API key is not set in server.js; place endpoints will fail.",
    );
  }

  app.listen(port, () => {
    console.log(`Server running on port ${port}`);
  });
};

// Credentials come from the api .env file (EMAIL_USER and EMAIL_PASS).
// For Gmail, EMAIL_PASS must be an App Password, not your normal password.
const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

app.get("/", (req, res) => {
  res.send("Trip Planner Api");
});

// ---------- Google Places proxy (Places API New) ----------
// The key lives only on the server: GOOGLE_PLACES_API_KEY at the top of this file

app.post("/api/places/autocomplete", async (req, res) => {
  const input =
    typeof req.body?.input === "string" ? req.body.input.trim() : "";
  if (!input || input.length > 200) {
    return res
      .status(400)
      .json({ error: "Search text must be between 1 and 200 characters." });
  }

  const apiKey = GOOGLE_PLACES_API_KEY;
  if (!apiKey) {
    return res.status(500).json({
      error: "Google Places API key is not configured on the server.",
    });
  }

  try {
    const response = await axios.post(
      placesAutocompleteUrl,
      {
        input,
        languageCode: "en",
        ...(typeof req.body.sessionToken === "string" && {
          sessionToken: req.body.sessionToken,
        }),
      },
      {
        headers: { "X-Goog-Api-Key": apiKey },
        timeout: 10000,
      },
    );
    return res.status(200).json(response.data);
  } catch (error) {
    console.error(
      "Google Places autocomplete request failed:",
      error.response?.data ?? error.message,
    );
    return res.status(error.response?.status ?? 502).json({
      error:
        error.response?.data?.error?.message ?? "Google Places request failed.",
    });
  }
});

app.get("/api/places/details/:placeId", async (req, res) => {
  const placeId =
    typeof req.params.placeId === "string" ? req.params.placeId : "";
  if (!placeId || placeId.length > 200) {
    return res.status(400).json({ error: "A valid place id is required." });
  }

  const apiKey = GOOGLE_PLACES_API_KEY;
  if (!apiKey) {
    return res.status(500).json({
      error: "Google Places API key is not configured on the server.",
    });
  }

  try {
    // Request only fields consumed by the app to limit the Places API response.
    const response = await axios.get(
      `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`,
      {
        params:
          typeof req.query.sessionToken === "string"
            ? { sessionToken: req.query.sessionToken }
            : {},
        headers: {
          "X-Goog-Api-Key": apiKey,
          "X-Goog-FieldMask": "formattedAddress,photos",
        },
        timeout: 10000,
      },
    );
    return res.status(200).json(response.data);
  } catch (error) {
    console.error(
      "Google Places details request failed:",
      error.response?.data ?? error.message,
    );
    return res.status(error.response?.status ?? 502).json({
      error:
        error.response?.data?.error?.message ?? "Google Places request failed.",
    });
  }
});

app.get("/api/places/photo", async (req, res) => {
  const photoName = typeof req.query.name === "string" ? req.query.name : "";
  if (!/^places\/[A-Za-z0-9_-]+\/photos\/[A-Za-z0-9_-]+$/.test(photoName)) {
    return res.status(400).json({ error: "A valid photo name is required." });
  }

  // Read the key from .env (never hardcode it)
  const apiKey = GOOGLE_PLACES_API_KEY;
  if (!apiKey) {
    return res.status(500).json({
      error: "Google Places API key is not configured on the server.",
    });
  }

  try {
    // Stream the image through the server so the API key stays out of the app bundle.
    const encodedPhotoName = photoName
      .split("/")
      .map(encodeURIComponent)
      .join("/");
    const response = await axios.get(
      `https://places.googleapis.com/v1/${encodedPhotoName}/media`,
      {
        params: { maxWidthPx: 800 },
        headers: { "X-Goog-Api-Key": apiKey },
        responseType: "stream",
        timeout: 15000,
      },
    );
    res.setHeader(
      "Content-Type",
      response.headers["content-type"] ?? "image/jpeg",
    );
    // Let the phone cache the image so the same photo is not re-requested (and re-billed)
    res.setHeader("Cache-Control", "public, max-age=86400");
    response.data.pipe(res);
  } catch (error) {
    console.error(
      "Google Places photo request failed:",
      error.response?.status ?? error.message,
    );
    return res.status(error.response?.status ?? 502).json({
      error: "Google Places photo request failed.",
    });
  }
});

// ---------- Trips ----------

app.use("/api/trips", (req, res, next) => {
  // Avoid running trip queries while MongoDB is disconnected or still connecting.
  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({
      error: "Database unavailable; trip data cannot be accessed right now.",
    });
  }
  next();
});

app.post("/api/trips", async (req, res) => {
  try {
    const {
      tripName,
      startDate,
      endDate,
      startDay,
      endDay,
      background,
      destinationCoordinates,
      budget = 0,
      expenses = [],
      placesToVisit = [],
      itinerary = [],
      travelers = [],
      clerkUserId,
    } = req.body;

    // The app currently sends "userDataId"; accept both names
    const userData = req.body.userData ?? req.body.userDataId ?? {};

    if (!clerkUserId) {
      return res.status(401).json({ error: "User id is required" });
    }
    if (
      !tripName ||
      !startDate ||
      !endDate ||
      !startDay ||
      !endDay ||
      !background
    ) {
      return res.status(400).json({ error: "Missing required trip fields" });
    }

    // Reuse the local user record, creating it from Clerk data on the first trip.
    let user = await User.findOne({ clerkUserId });
    if (!user) {
      const { email, name } = userData;
      if (!email) {
        return res.status(400).json({ error: "User email is required" });
      }
      user = new User({ clerkUserId, email, name });
      await user.save();
    }

    const trip = new Trip({
      tripName,
      startDate,
      endDate,
      startDay,
      endDay,
      background,
      destinationCoordinates,
      host: user._id,
      travelers: [user._id, ...travelers],
      budget,
      expenses,
      placesToVisit,
      itinerary,
    });
    await trip.save();

    // The app reads response.data.trip, so the trip must be in the response
    res.status(201).json({ message: "Trip created successfully!", trip });
  } catch (error) {
    console.log("Error", error);
    res.status(500).json({ error: "failed to create trip" });
  }
});

app.get("/api/trips", async (req, res) => {
  try {
    // GET requests should use query params, not a body
    const clerkUserId =
      typeof req.query.clerkUserId === "string" ? req.query.clerkUserId : "";
    const email = typeof req.query.email === "string" ? req.query.email : "";

    if (!clerkUserId) {
      return res.status(401).json({ error: "User id is required" });
    }

    let user = await User.findOne({ clerkUserId });
    if (!user) {
      if (!email) {
        return res.status(400).json({ error: "User email is required" });
      }
      user = new User({ clerkUserId, email, name: "" });
      await user.save();
    }

    // Include trips the user hosts as well as trips they were invited to.
    const trips = await Trip.find({
      $or: [{ host: user._id }, { travelers: user._id }],
    }).populate("host travelers");
    res.status(200).json({ trips });
  } catch (error) {
    console.log("Error", error);
    res.status(500).json({ error: "Failed to fetch trips" });
  }
});
app.delete("/api/trips/:tripId", async (req, res) => {
  try {
    const { tripId } = req.params;
    const clerkUserId =
      typeof req.query.clerkUserId === "string" ? req.query.clerkUserId : "";

    if (!mongoose.isValidObjectId(tripId)) {
      return res.status(400).json({ error: "Invalid trip id" });
    }
    if (!clerkUserId) {
      return res.status(401).json({ error: "User id is required" });
    }

    const user = await User.findOne({ clerkUserId });
    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    const trip = await Trip.findById(tripId);
    if (!trip) {
      return res.status(404).json({ error: "Trip not found" });
    }

    // Only the person who created the trip can delete it
    if (String(trip.host) !== String(user._id)) {
      return res
        .status(403)
        .json({ error: "Only the trip host can delete this trip" });
    }

    await Trip.findByIdAndDelete(tripId);

    res.status(200).json({ message: "Trip deleted successfully", tripId });
  } catch (error) {
    console.log("Error deleting trip", error);
    res.status(500).json({ error: "Failed to delete trip" });
  }
});

app.post("/api/trips/:tripId/places", async (req, res) => {
  try {
    const { tripId } = req.params;
    const { placeId, sessionToken } = req.body;

    if (!mongoose.isValidObjectId(tripId)) {
      return res.status(400).json({ error: "Invalid trip id" });
    }
    if (
      typeof placeId !== "string" ||
      !/^[A-Za-z0-9_-]{1,200}$/.test(placeId)
    ) {
      return res.status(400).json({ error: "A valid place id is required" });
    }

    const apiKey = GOOGLE_PLACES_API_KEY;
    if (!apiKey) {
      return res.status(500).json({
        error: "Google Places API key is not configured on the server.",
      });
    }

    const trip = await Trip.findById(tripId);
    if (!trip) {
      return res.status(404).json({ error: "Trip is not found" });
    }

    // Places API (New): the key and field mask go in headers.
    // Passing the same session token as the autocomplete requests keeps them
    // in one billed session.
    let details;
    try {
      const response = await axios.get(
        `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`,
        {
          params: typeof sessionToken === "string" ? { sessionToken } : {},
          headers: {
            "X-Goog-Api-Key": apiKey,
            "X-Goog-FieldMask": PLACE_DETAILS_FIELDS,
          },
          timeout: 10000,
        },
      );
      details = response.data;
    } catch (googleError) {
      console.error(
        "Google Places details request failed:",
        googleError.response?.data ?? googleError.message,
      );
      return res.status(googleError.response?.status ?? 502).json({
        error:
          googleError.response?.data?.error?.message ??
          "Google places api error",
      });
    }

    const lat = details.location?.latitude ?? 0;
    const lng = details.location?.longitude ?? 0;
    const summary = details.editorialSummary?.text;
    const firstReview = details.reviews?.[0]?.text?.text;

    // Field names match models/trip.js (geometry.viewport uses north / south)
    const placeData = {
      name: details.displayName?.text || "random place",
      phoneNumber: details.nationalPhoneNumber || "",
      website: details.websiteUri || "",
      openingHours: details.regularOpeningHours?.weekdayDescriptions || [],
      // Photo names, not URLs, so the API key is never saved in the database.
      // The app builds the image URL with the proxy:
      //   `${API_URL}/api/places/photo?name=${encodeURIComponent(name)}`
      photos: details.photos?.map((photo) => photo.name) || [],
      reviews:
        details.reviews?.map((review) => ({
          authorName: review.authorAttribution?.displayName || "Unknown",
          rating: review.rating || 0,
          text: review.text?.text || "",
        })) || [],
      types: details.types || [],
      formatted_address: details.formattedAddress || "No address available",
      briefDescription: summary
        ? `${summary.slice(0, 200)}..`
        : firstReview
          ? `${firstReview.slice(0, 200)}...`
          : `Located in ${
              details.addressComponents?.[2]?.longText ||
              details.formattedAddress ||
              "this area"
            }, A nice place to visit`,
      geometry: {
        locations: { lat, lng },
        viewport: {
          north: {
            lat: details.viewport?.high?.latitude ?? lat,
            lng: details.viewport?.high?.longitude ?? lng,
          },
          south: {
            lat: details.viewport?.low?.latitude ?? lat,
            lng: details.viewport?.low?.longitude ?? lng,
          },
        },
      },
    };

    const updatedTrip = await Trip.findByIdAndUpdate(
      tripId,
      { $push: { placesToVisit: placeData } },
      { new: true },
    );
    res
      .status(200)
      .json({ message: "Place added successfully", trip: updatedTrip });
  } catch (error) {
    console.log("Error", error);
    res.status(500).json({ error: "failed to add place trip" });
  }
});

app.get("/api/trips/:tripId", async (req, res) => {
  try {
    const { tripId } = req.params;
    const { clerkUserId } = req.query;

    if (!mongoose.isValidObjectId(tripId)) {
      return res.status(400).json({ error: "Invalid trip id" });
    }
    if (!clerkUserId) {
      return res.status(401).json({ error: "User id is req" });
    }
    const user = await User.findOne({ clerkUserId });
    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    const trip = await Trip.findById(tripId).populate("host travelers");

    if (!trip) {
      return res.status(404).json({ error: "No trip found" });
    }

    res.status(200).json({ trip });
  } catch (error) {
    console.log("Error", error);
    res.status(500).json({ error: "failed" });
  }
});

// ---------- Email ----------
// TODO: protect this route (auth + rate limit); as written anyone who can reach
// the server can send email from your account.

app.post("/api/send-email", async (req, res) => {
  try {
    const { email, subject, message } = req.body;
    if (!email || !subject || !message) {
      return res
        .status(400)
        .json({ error: "Email subject and message is req" });
    }

    if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
      return res
        .status(500)
        .json({ error: "Email is not configured on the server." });
    }

    const mailOptions = {
      from: process.env.EMAIL_USER,
      to: email,
      subject: subject,
      text: message,
    };

    await transporter.sendMail(mailOptions);
    res.status(200).json({ message: "Email sent successfully" });
  } catch (error) {
    console.log("Error", error);
    res.status(500).json({ error: "Failed to send email" });
  }
});

// ---------- Itinerary ----------

// Converts a Places API (New) place into the shape stored in the Trip schema
const buildPlaceData = (details) => {
  const lat = details.location?.latitude ?? 0;
  const lng = details.location?.longitude ?? 0;
  const summary = details.editorialSummary?.text;
  const firstReview = details.reviews?.[0]?.text?.text;

  return {
    name: details.displayName?.text || "Unknown place",
    phoneNumber: details.nationalPhoneNumber || "",
    website: details.websiteUri || "",
    openingHours: details.regularOpeningHours?.weekdayDescriptions || [],
    // Photo names, not URLs, so the API key is never saved in the database
    photos: details.photos?.map((photo) => photo.name) || [],
    reviews:
      details.reviews?.map((review) => ({
        authorName: review.authorAttribution?.displayName || "Unknown",
        rating: review.rating || 0,
        text: review.text?.text || "",
      })) || [],
    types: details.types || [],
    formatted_address: details.formattedAddress || "No address available",
    briefDescription: summary
      ? `${summary.slice(0, 200)}..`
      : firstReview
        ? `${firstReview.slice(0, 200)}...`
        : `Located in ${
            details.addressComponents?.[2]?.longText ||
            details.formattedAddress ||
            "this area"
          }, A nice place to visit`,
    geometry: {
      locations: { lat, lng },
      viewport: {
        north: {
          lat: details.viewport?.high?.latitude ?? lat,
          lng: details.viewport?.high?.longitude ?? lng,
        },
        south: {
          lat: details.viewport?.low?.latitude ?? lat,
          lng: details.viewport?.low?.longitude ?? lng,
        },
      },
    },
  };
};

app.post("/api/trips/:tripId/itinerary", async (req, res) => {
  try {
    const { tripId } = req.params;
    const { placeId, date, placeData, sessionToken } = req.body;

    if (!mongoose.isValidObjectId(tripId)) {
      return res.status(400).json({ error: "Invalid trip id" });
    }
    if (!date) {
      return res.status(400).json({ error: "Date is required" });
    }
    if (!placeId && !placeData) {
      return res
        .status(400)
        .json({ error: "Either placeId or placeData is required" });
    }

    const trip = await Trip.findById(tripId);
    if (!trip) {
      return res.status(404).json({ error: "Trip is not found" });
    }

    let activityData;

    if (placeData) {
      // A place already saved on the trip: copy it onto the day
      activityData = {
        date,
        name: placeData.name || "Unknown place",
        phoneNumber: placeData.phoneNumber || "",
        website: placeData.website || "",
        openingHours: placeData.openingHours || [],
        photos: placeData.photos || [],
        reviews: placeData.reviews || [],
        types: placeData.types || [],
        formatted_address:
          placeData.formatted_address || "No address available",
        briefDescription: placeData.briefDescription || "No description found",
        // Key names match models/trip.js: locations, north and south
        geometry: placeData.geometry || {
          locations: { lat: 0, lng: 0 },
          viewport: {
            north: { lat: 0, lng: 0 },
            south: { lat: 0, lng: 0 },
          },
        },
      };
    } else {
      // A place found through search: load its details from Places API (New)
      if (
        typeof placeId !== "string" ||
        !/^[A-Za-z0-9_-]{1,200}$/.test(placeId)
      ) {
        return res.status(400).json({ error: "A valid place id is required" });
      }

      let details;
      try {
        const response = await axios.get(
          `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`,
          {
            params: typeof sessionToken === "string" ? { sessionToken } : {},
            headers: {
              "X-Goog-Api-Key": GOOGLE_PLACES_API_KEY,
              "X-Goog-FieldMask": PLACE_DETAILS_FIELDS,
            },
            timeout: 10000,
          },
        );
        details = response.data;
      } catch (googleError) {
        console.error(
          "Google Places details request failed:",
          googleError.response?.data ?? googleError.message,
        );
        return res.status(googleError.response?.status ?? 502).json({
          error:
            googleError.response?.data?.error?.message ??
            "Google places api error",
        });
      }

      activityData = { ...buildPlaceData(details), date };
    }

    const existingItinerary = trip.itinerary.find((item) => item.date === date);
    let updatedTrip;
    if (existingItinerary) {
      updatedTrip = await Trip.findByIdAndUpdate(
        tripId,
        { $push: { "itinerary.$[elem].activities": activityData } },
        { arrayFilters: [{ "elem.date": date }], new: true },
      );
    } else {
      updatedTrip = await Trip.findByIdAndUpdate(
        tripId,
        { $push: { itinerary: { date, activities: [activityData] } } },
        { new: true },
      );
    }

    res.status(200).json({
      message: "Activity added to itinerary successfully",
      trip: updatedTrip,
    });
  } catch (error) {
    console.log("Error adding Itinerary", error);
    res.status(500).json({ error: "failed to add activity to itinerary" });
  }
});

startServer();
