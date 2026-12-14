import {
  ActivityIndicator,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  useFocusEffect,
  useNavigation,
  useRoute,
  type RouteProp,
} from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { HomeStackParamList } from "../navigation/HomeStack";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { Ionicons, MaterialIcons } from "@expo/vector-icons";
import dayjs from "dayjs";
import { useAuth, useUser } from "@clerk/expo";
import axios from "axios";
import { API_URL } from "../config/api";
import { askGemini } from "../services/gemini";
import ExploreTab from "../components/ExploreTab";

const TABS = ["Overview", "Itinerary", "Explore", "$"];

const categories = [
  "Flight",
  "Lodging",
  "Shopping",
  "Food",
  "Drinks",
  "Activities",
  "Sightseeing",
  "Transportation",
  "Entertainment",
  "Miscellaneous",
];

const splitOptions = [
  { label: "Don't Split", value: "Don't Split" },
  { label: "Everyone", value: "Everyone" },
];

const QUICK_ACTIONS = [
  {
    title: "Add a reservation",
    subtitle: "Forward an email or add reservation details",
    icon: "calendar-outline",
  },
  {
    title: "Explore things to do",
    subtitle: "Add places from top blogs",
    icon: "compass-outline",
  },
];

const RESERVATION_TYPES = [
  { label: "Flight", icon: "airplane" },
  { label: "Lodging", icon: "bed" },
  { label: "Rental car", icon: "car" },
  { label: "Restaurant", icon: "restaurant" },
  { label: "Other", icon: "ellipsis-horizontal" },
];

// Place categories shown as chips, and the text colour for each
const ALLOWED_PLACE_TYPES = [
  "rv_park",
  "tourist_attraction",
  "lodging",
  "point_of_interest",
  "establishment",
];

const TYPE_COLORS: Record<string, string> = {
  rv_park: "text-green-600",
  tourist_attraction: "text-blue-600",
  lodging: "text-purple-600",
  point_of_interest: "text-orange-600",
  establishment: "text-gray-600",
};

type Suggestion = {
  placeId: string;
  text: string;
};

// A place suggested by Gemini and matched to a real Google place id
type AIPlace = {
  id: string; // Google place id
  name: string;
  description: string;
  address: string;
};

// Session tokens group autocomplete requests and the final details call into one billed session
const newSessionToken = () =>
  "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });

// The server saves photo NAMES (places/ID/photos/ID). The image is loaded through
// the server's photo proxy, so no Google key is needed in the app.
const getPhotoUrl = (photo?: string) => {
  if (!photo) return null;
  if (photo.startsWith("http")) return photo; // places saved by the old route stored full URLs
  return `${API_URL}/api/places/photo?name=${encodeURIComponent(photo)}`;
};

// Picks the server's error message when there is one
const getErrorMessage = (e: unknown, fallback: string) => {
  if (axios.isAxiosError(e)) {
    if (e.response) {
      return e.response.data?.error ?? `${fallback} (${e.response.status})`;
    }
    return `Could not reach the server at ${API_URL}.`;
  }
  return e instanceof Error ? e.message : fallback;
};

const getAverageRating = (reviews?: any[]) => {
  if (!reviews || reviews.length === 0) return 0;
  const total = reviews.reduce((sum, review) => sum + (review.rating || 0), 0);
  return Number((total / reviews.length).toFixed(1));
};

const renderStars = (rating: number) => {
  const stars = [];
  const fullStars = Math.floor(rating);
  const halfStar = rating % 1 >= 0.5;

  for (let i = 0; i < 5; i++) {
    if (i < fullStars) {
      stars.push(<Ionicons key={i} name="star" size={14} color="#FFD700" />);
    } else if (i === fullStars && halfStar) {
      stars.push(
        <Ionicons key={i} name="star-half" size={14} color="#FFD700" />,
      );
    } else {
      stars.push(
        <Ionicons key={i} name="star-outline" size={14} color="#FFD700" />,
      );
    }
  }
  return stars;
};

// Returns today's line from Google's weekday descriptions, e.g. "Monday: 8:00 AM - 5:00 PM"
const getCurrentDayHours = (openingHours?: string[]) => {
  if (!openingHours || openingHours.length === 0) return "Hours unavailable";
  const today = dayjs().format("dddd").toLowerCase();
  const todayHours = openingHours.find((line) =>
    line.toLowerCase().startsWith(today),
  );
  return todayHours || openingHours[0];
};

const renderPlaceTypes = (types?: string[]) => {
  const filteredTypes =
    types?.filter((type) => ALLOWED_PLACE_TYPES.includes(type)) ?? [];

  return filteredTypes.map((type) => (
    <View key={type} className="bg-gray-100 px-3 py-1 rounded-full mr-2 mb-1">
      <Text
        className={`text-xs font-medium ${TYPE_COLORS[type] ?? "text-teal-700"} capitalize`}
      >
        {type.replace(/_/g, " ")}
      </Text>
    </View>
  ));
};

const PlanTripScreen = () => {
  const navigation =
    useNavigation<NativeStackNavigationProp<HomeStackParamList, "PlanTrip">>();
  const route = useRoute<RouteProp<HomeStackParamList, "PlanTrip">>();
  const { trip: initialTrip } = route.params;
  const [trip, setTrip] = useState(initialTrip);
  const [showNotes, setShowNotes] = useState(false);
  const [showPlaces, setShowPlaces] = useState(true);
  const [selectedTab, setSelectedTab] = useState("Overview");
  const [modalVisible, setModalVisible] = useState(false);
  const [modalMode, setModalMode] = useState<
    "place" | "expense" | "editExpense" | "ai"
  >("place");
  const [activePlace, setActivePlace] = useState<any>(null);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [error, setError] = useState("");
  const { user } = useUser();
  const { getToken } = useAuth();
  const insets = useSafeAreaInsets();

  // Place search state
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const sessionToken = useRef(newSessionToken());
  const requestCounter = useRef(0);

  // AI suggestions state
  const [AILoading, setAILoading] = useState(false);
  const [aiPlaces, setAIPlaces] = useState<AIPlace[]>([]);

  // Expenses state
  const [expenses, setExpenses] = useState<any[]>([]);
  const [editExpense, setEditExpense] = useState<any>(null);
  const [expenseError, setExpenseError] = useState("");
  const [expenseForm, setExpenseForm] = useState({
    description: "",
    category: "",
    amount: "",
    paidBy: "",
    splitOption: "Don't Split",
  });

  // The schema field is placesToVisit (with an s); placeToVisit is kept as a fallback
  const placesToVisit = Array.isArray(trip?.placesToVisit)
    ? trip.placesToVisit
    : Array.isArray(trip?.placeToVisit)
      ? trip.placeToVisit
      : [];

  const fetchTrips = useCallback(async () => {
    try {
      const clerkUserId = user?.id;
      if (!clerkUserId || !trip._id) {
        setError("user or ID missing");
        return;
      }

      const token = await getToken();

      const response = await axios.get(`${API_URL}/api/trips/${trip._id}`, {
        params: { clerkUserId },
        headers: { Authorization: `Bearer ${token}` },
      });

      setTrip(response.data.trip);
      setError("");
    } catch (e) {
      console.error("Failed to fetch trip", e);
      setError(getErrorMessage(e, "Failed to fetch trip"));
    }
  }, [getToken, trip._id, user?.id]);

  useFocusEffect(
    useCallback(() => {
      fetchTrips();
    }, [fetchTrips]),
  );

  const closeModal = () => {
    requestCounter.current += 1; // ignore any in-flight responses
    setModalVisible(false);
    setSelectedDate(null);
    setModalMode("place");
    setQuery("");
    setSuggestions([]);
    setSearchError("");
    setExpenseError("");
    setSearching(false);
    sessionToken.current = newSessionToken(); // fresh session for the next search
  };

  const handleAddPlace = async (placeId: string) => {
    try {
      if (!placeId || !trip?._id) {
        setSearchError("Place or trip id missing");
        return;
      }
      setSearching(true);
      setSearchError("");

      const token = await getToken();

      if (selectedDate) {
        // Added from a day in the Itinerary tab: save it to that day
        await axios.post(
          `${API_URL}/api/trips/${trip._id}/itinerary`,
          { placeId, date: selectedDate, sessionToken: sessionToken.current },
          { headers: { Authorization: `Bearer ${token}` } },
        );
      } else {
        // Added from the Overview tab: save it to Places to Visit
        await axios.post(
          `${API_URL}/api/trips/${trip._id}/places`,
          { placeId, sessionToken: sessionToken.current },
          { headers: { Authorization: `Bearer ${token}` } },
        );
      }

      await fetchTrips();
      closeModal();
    } catch (e) {
      console.error("Failed to add place", e);
      // Keep the sheet open so the error is visible and the user can retry
      setSearchError(getErrorMessage(e, "Failed to add place"));
      setSearching(false);
    }
  };

  // Debounced autocomplete through the server: waits 300 ms and needs 3+ characters
  useEffect(() => {
    if (!modalVisible) return;

    const requestId = ++requestCounter.current;
    const text = query.trim();

    if (text.length < 3) {
      setSuggestions([]);
      setSearchError("");
      setSearching(false);
      return;
    }

    const timer = setTimeout(async () => {
      try {
        setSearching(true);
        setSearchError("");

        const res = await fetch(`${API_URL}/api/places/autocomplete`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            input: text,
            sessionToken: sessionToken.current,
          }),
        });
        const body = await res.json().catch(() => ({}));
        if (requestId !== requestCounter.current) return;

        if (!res.ok) {
          console.log("Autocomplete error", res.status, body);
          setSearchError(
            typeof body?.error === "string"
              ? body.error
              : `Search failed (${res.status})`,
          );
          return;
        }

        const results: Suggestion[] = (body.suggestions ?? [])
          .filter((s: any) => s.placePrediction)
          .map((s: any) => ({
            placeId: s.placePrediction.placeId,
            text: s.placePrediction.text?.text ?? "",
          }));
        setSuggestions(results);
      } catch (e) {
        console.log("Autocomplete network error", e);
        if (requestId === requestCounter.current) {
          setSearchError(`Could not reach the server at ${API_URL}.`);
        }
      } finally {
        if (requestId === requestCounter.current) setSearching(false);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [query, modalVisible]);

  const dateRange =
    trip?.startDate && trip?.endDate
      ? `${dayjs(trip.startDate).format("MMM D")} - ${dayjs(trip.endDate).format("MMM D")}`
      : "Dates not set";

  const renderPlaceCard = (place: any, index: number) => {
    // Compare by _id when available so two places with the same name don't expand together
    const isActive =
      !!activePlace &&
      (activePlace._id && place?._id
        ? activePlace._id === place._id
        : activePlace.name === place?.name);
    const photoUrl = getPhotoUrl(place?.photos?.[0]);
    const rating = getAverageRating(place?.reviews);
    const hasReviews =
      Array.isArray(place?.reviews) && place.reviews.length > 0;
    const typeChips = renderPlaceTypes(place?.types);

    return (
      <View
        className="mb-4 bg-white rounded-xl shadow-sm overflow-hidden border border-gray-100"
        key={place?._id ?? index}
      >
        <TouchableOpacity
          className="flex-row items-center"
          onPress={() => setActivePlace(isActive ? null : place)}
        >
          {photoUrl ? (
            <Image
              className="w-24 h-24 rounded-l-xl"
              source={{ uri: photoUrl }}
            />
          ) : (
            <View className="w-24 h-24 rounded-l-xl bg-gray-100 items-center justify-center">
              <Ionicons name="image-outline" size={24} color="#9CA3AF" />
            </View>
          )}
          <View className="flex-1 p-3">
            <Text
              className="text-gray-600 font-bold text-base mb-1"
              numberOfLines={1}
            >
              {place?.name ?? "Unnamed place"}
            </Text>

            <Text className="text-gray-600 text-sm leading-5" numberOfLines={3}>
              {place?.briefDescription || "No description available"}
            </Text>
            <View className="flex-row items-center mt-1">
              {hasReviews ? (
                <>
                  {renderStars(rating)}
                  <Text className="ml-1 text-xs text-gray-600">
                    ({rating}/5)
                  </Text>
                </>
              ) : (
                <Text className="text-xs text-gray-400">No reviews yet</Text>
              )}
            </View>
          </View>
        </TouchableOpacity>

        {isActive && (
          <View className="p-4 bg-gray-50 border-t border-gray-200">
            <View className="mb-4">
              <View className="flex-row items-center">
                <Ionicons name="location" size={16} color="#4B5563" />
                <Text className="text-sm font-semibold text-gray-700 ml-1">
                  Address
                </Text>
              </View>
              <Text className="text-sm text-gray-600 mt-1">
                {place.formatted_address || "No address available"}
              </Text>
            </View>

            {place.openingHours?.length > 0 && (
              <View className="mb-4">
                <View className="flex-row items-center">
                  <Ionicons name="time" size={16} color="#4B5563" />
                  <Text className="text-sm font-semibold text-gray-700 ml-1">
                    Hours
                  </Text>
                </View>
                <Text className="text-sm text-gray-600 mt-1">
                  {getCurrentDayHours(place.openingHours)}
                </Text>
              </View>
            )}

            {/* !! keeps empty strings from being rendered outside <Text> */}
            {!!place.phoneNumber && (
              <View className="mb-4">
                <View className="flex-row items-center">
                  <Ionicons name="call" size={16} color="#4B5563" />
                  <Text className="text-sm font-semibold text-gray-700 ml-1">
                    Phone
                  </Text>
                </View>
                <Text className="text-sm text-gray-600 mt-1">
                  {place.phoneNumber}
                </Text>
              </View>
            )}

            {!!place.website && (
              <View className="mb-4">
                <View className="flex-row items-center">
                  <Ionicons name="globe" size={16} color="#4B5563" />
                  <Text className="text-sm font-semibold text-gray-700 ml-1">
                    Website
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => Linking.openURL(place.website)}
                >
                  <Text
                    className="text-sm text-blue-600 mt-1 underline"
                    numberOfLines={2}
                  >
                    {place.website}
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            {typeChips.length > 0 && (
              <View>
                <View className="flex-row items-center">
                  <Ionicons name="pricetag" size={16} color="#4B5563" />
                  <Text className="text-sm font-semibold text-gray-700 ml-1">
                    Categories
                  </Text>
                </View>
                <View className="flex-row flex-wrap mt-1">{typeChips}</View>
              </View>
            )}
          </View>
        )}
      </View>
    );
  };

  const renderOverview = () => (
    <ScrollView
      className="flex-1 px-4 pt-4"
      contentContainerStyle={{ paddingBottom: 140 }}
      showsVerticalScrollIndicator={false}
    >
      {/* Level progress */}
      <View className="bg-white rounded-2xl p-4 mb-4 shadow-sm">
        <View className="flex-row justify-between items-center mb-2">
          <Text className="text-sm text-gray-500">Wayora level</Text>
          <View className="bg-blue-50 px-2 py-0.5 rounded-full">
            <Text className="text-xs font-semibold text-blue-600">Basic</Text>
          </View>
        </View>
        <View className="w-full h-2 bg-gray-200 rounded-full overflow-hidden">
          <View className="w-1/4 h-full bg-blue-500 rounded-full" />
        </View>
      </View>

      {/* Quick actions */}
      <View className="flex-row justify-between mb-4">
        {QUICK_ACTIONS.map((card, index) => (
          <View
            key={index}
            className="w-[48%] bg-white p-4 rounded-2xl shadow-sm"
          >
            <View className="w-9 h-9 rounded-full bg-orange-100 items-center justify-center mb-3">
              <Ionicons name={card.icon as any} size={18} color="#FF5722" />
            </View>
            <Text className="font-semibold mb-1 text-sm text-gray-900">
              {card.title}
            </Text>
            <Text className="text-xs text-gray-500 mb-4">{card.subtitle}</Text>
            <View className="flex-row justify-between items-center">
              <TouchableOpacity>
                <Text className="text-gray-400 text-xs font-medium">Skip</Text>
              </TouchableOpacity>
              <TouchableOpacity className="bg-orange-500 rounded-full px-3 py-1">
                <Text className="text-white text-xs font-semibold">Start</Text>
              </TouchableOpacity>
            </View>
          </View>
        ))}
      </View>

      {/* Reservations */}
      <View className="bg-white rounded-2xl p-4 mb-4 shadow-sm">
        <Text className="font-semibold mb-3 text-base text-gray-900">
          Reservations and attachments
        </Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          {RESERVATION_TYPES.map((item, index) => (
            <TouchableOpacity key={index} className="items-center mr-5">
              <View className="w-14 h-14 rounded-2xl bg-gray-100 items-center justify-center">
                <Ionicons name={item.icon as any} size={24} color="#374151" />
              </View>
              <Text className="text-xs mt-1.5 text-gray-700">{item.label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {/* Notes */}
      <View className="bg-white rounded-2xl mb-4 shadow-sm overflow-hidden">
        <TouchableOpacity
          className="p-4 flex-row justify-between items-center"
          onPress={() => setShowNotes(!showNotes)}
          activeOpacity={0.7}
        >
          <View className="flex-row items-center">
            <Ionicons name="document-text-outline" size={20} color="#374151" />
            <Text className="ml-2 font-semibold text-gray-900">Notes</Text>
          </View>
          <Ionicons
            name={showNotes ? "chevron-up" : "chevron-down"}
            color="gray"
            size={20}
          />
        </TouchableOpacity>
        {showNotes && (
          <View className="px-4 pb-4">
            <Text className="text-gray-500 text-sm">
              Write or paste general notes here, e.g. how to get around, local
              tips, reminders
            </Text>
          </View>
        )}
      </View>

      {/* Places to visit */}
      <View className="bg-white rounded-2xl mb-4 shadow-sm overflow-hidden">
        <TouchableOpacity
          className="p-4 flex-row justify-between items-center"
          onPress={() => setShowPlaces(!showPlaces)}
          activeOpacity={0.7}
        >
          <View className="flex-row items-center">
            <Ionicons name="location-outline" size={20} color="#374151" />
            <Text className="ml-2 font-semibold text-gray-900">
              Places to Visit
            </Text>
            {placesToVisit.length > 0 && (
              <View className="ml-2 bg-gray-100 rounded-full px-2 py-0.5">
                <Text className="text-xs text-gray-600">
                  {placesToVisit.length}
                </Text>
              </View>
            )}
          </View>
          <Ionicons
            name={showPlaces ? "chevron-up" : "chevron-down"}
            color="gray"
            size={20}
          />
        </TouchableOpacity>
        {showPlaces && (
          <View className="px-4 pb-4">
            {placesToVisit.map((place: any, index: number) =>
              renderPlaceCard(place, index),
            )}

            {placesToVisit.length === 0 && (
              <Text className="text-sm text-gray-500 mb-2">
                No places added yet
              </Text>
            )}
            <TouchableOpacity
              onPress={() => {
                setSelectedDate(null);
                setModalMode("place");
                setModalVisible(true);
              }}
              className="border border-dashed border-gray-300 rounded-xl px-4 py-3 mt-1 flex-row items-center justify-center"
            >
              <Ionicons name="add" size={18} color="#6B7280" />
              <Text className="text-sm text-gray-500 ml-1">Add a place</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    </ScrollView>
  );

  const renderPlaceholder = (title: string) => (
    <View className="flex-1 items-center justify-center px-8">
      <View className="w-16 h-16 rounded-full bg-gray-100 items-center justify-center mb-3">
        <Ionicons name="construct-outline" size={28} color="#9CA3AF" />
      </View>
      <Text className="text-base font-semibold text-gray-900">{title}</Text>
      <Text className="text-sm text-gray-500 text-center mt-1">
        This section is coming soon.
      </Text>
    </View>
  );

  const generateTripData = () => {
    const start = dayjs(trip.startDate || new Date());
    const end = dayjs(trip.endDate || new Date());
    const days = [];
    for (let d = start; d.isBefore(end) || d.isSame(end); d = d.add(1, "day")) {
      days.push(d);
    }
    return days.map((d) => ({
      label: d.format("ddd D/M"),
      value: d.format("YYYY-MM-DD"),
    }));
  };

  // Asks Gemini for 5 places, then matches each one to a real Google place through the
  // server's search route (so no Google key is needed in the app)
  const fetchAIPlaces = async () => {
    if (AILoading) return;
    setAILoading(true);
    setError("");

    try {
      const destination = trip?.tripName || "a popular destination";

      const reply = await askGemini({
        system: `You are a travel assistant for ${destination}. Return a JSON array of 5 objects, each representing a top place to visit. Each object must have exactly these fields: "name" (string), "description" (string, 50-100 words), "address" (string). Return only valid JSON, with no markdown or extra text. Example: [{"name":"Place 1","description":"A beautiful place...","address":"123 Main St"}]`,
        prompt: `List 5 top places to visit in ${destination} in JSON format.`,
        json: true,
      });

      // Gemini can still wrap the JSON in fences or add text, so clean it before parsing
      const cleaned = reply.trim().replace(/```json\n?|\n?```/g, "");
      const jsonMatch = cleaned.match(/\[[\s\S]*\]/);
      if (!jsonMatch) {
        throw new Error("No valid JSON found in the AI response");
      }

      let parsed: any;
      try {
        parsed = JSON.parse(jsonMatch[0]);
      } catch (parseError) {
        console.log("Error parsing the AI response", parseError);
        throw new Error("The AI response was not valid JSON");
      }

      if (!Array.isArray(parsed) || parsed.length === 0) {
        throw new Error("The AI response had no places in it");
      }

      // Find the Google place id for each suggestion
      const resolved = await Promise.all(
        parsed.map(async (item: any): Promise<AIPlace | null> => {
          const name = String(item?.name ?? "").trim();
          if (!name) return null;
          const address = String(item?.address ?? "").trim();

          try {
            const res = await axios.post(`${API_URL}/api/places/autocomplete`, {
              input: `${name} ${address}`.trim().slice(0, 200),
            });
            const placeId = (res.data?.suggestions ?? []).find(
              (s: any) => s.placePrediction,
            )?.placePrediction?.placeId;

            if (!placeId) return null;
            return {
              id: placeId,
              name,
              description: String(item?.description ?? ""),
              address,
            };
          } catch (lookupError) {
            console.log(
              "Could not match a Google place for",
              name,
              lookupError,
            );
            return null;
          }
        }),
      );

      const found = resolved.filter((p): p is AIPlace => p !== null);
      if (found.length === 0) {
        throw new Error(
          "None of the AI suggestions could be matched to a place",
        );
      }

      setAIPlaces(found);
      setSelectedDate(null);
      setSearchError("");
      setModalMode("ai");
      setModalVisible(true);
    } catch (e) {
      console.log("Error fetching AI places", e);
      setError(getErrorMessage(e, "Failed to fetch AI recommendations"));
    } finally {
      setAILoading(false);
    }
  };

  const renderItineraryTab = () => {
    const dates = generateTripData();

    return (
      <ScrollView
        className="flex-1 px-4 pt-4 bg-gray-50"
        contentContainerStyle={{ paddingBottom: 140 }}
        showsVerticalScrollIndicator={false}
      >
        <TouchableOpacity
          onPress={fetchAIPlaces}
          disabled={AILoading}
          className={`${AILoading ? "bg-blue-300" : "bg-blue-500"} rounded-xl mb-4 shadow-sm`}
        >
          <View className="flex-row items-center justify-center p-3 gap-2">
            {AILoading ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <MaterialIcons name="auto-awesome" size={20} color="#fff" />
            )}
            <Text className="text-white font-semibold">
              {AILoading ? "Finding places..." : "Use AI to create Itinerary"}
            </Text>
          </View>
        </TouchableOpacity>
        <View className="mb-4">
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            {dates?.map((date, index) => (
              <TouchableOpacity
                onPress={() => setSelectedDate(date.value)}
                className={`px-4 py-2 mr-2 rounded-full ${selectedDate === date.value ? "bg-blue-500" : "bg-white border border-gray-200"}`}
                key={index}
              >
                <Text
                  className={`font-semibold text-sm ${selectedDate === date.value ? "text-white" : "text-gray-700"}`}
                >
                  {date.label}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
        {dates?.map((date, index) => {
          const itineraryForDate = (trip.itinerary || []).find(
            (item: any) => item.date == date.value,
          );
          const activities = itineraryForDate?.activities || [];

          return (
            <View
              key={index}
              className="mb-4 bg-white rounded-2xl p-4 shadow-sm"
            >
              <View className="flex-row items-center flex-wrap mb-2">
                <Text className="text-2xl font-extrabold text-gray-900 mr-2">
                  {date?.label}
                </Text>
                <Text className="text-gray-400 font-medium">
                  Add Subheading
                </Text>
              </View>

              <View className="flex-row items-center gap-3 mb-3">
                <Text className="text-blue-600 text-sm font-semibold">
                  + Auto-fill day
                </Text>
                <Text className="text-blue-600 text-sm font-semibold">
                  🗺️.Optimize route
                </Text>
                <Text className="bg-orange-400 text-xs font-bold text-white px-2 py-0.5 rounded-full overflow-hidden">
                  PRO
                </Text>
              </View>

              {activities.length > 0 ? (
                activities.map((place: any, idx: number) =>
                  renderPlaceCard(place, idx),
                )
              ) : (
                <View className="bg-gray-50 rounded-xl py-4 items-center border border-dashed border-gray-200">
                  <Text className="text-sm text-gray-500">
                    No Activities added for this date
                  </Text>
                </View>
              )}
              <TouchableOpacity
                onPress={() => {
                  setSelectedDate(date.value);
                  setModalMode("place");
                  setModalVisible(true);
                }}
                className="flex-row items-center bg-gray-100 rounded-lg px-4 py-3 mb-3"
              >
                <Ionicons name="location-outline" size={18} color="#777" />
                <Text>Add a place</Text>
              </TouchableOpacity>
            </View>
          );
        })}
      </ScrollView>
    );
  };

  // Adds a place to a day of the itinerary. The place is either one already saved on the trip
  // (sent as placeData) or has a Google place id (sent as placeId, e.g. an AI suggestion)
  const handleAddPlaceToItinerary = async (place: any, date: string) => {
    try {
      if (!trip._id || !date) {
        setError("Trip ID or date missing");
        return;
      }

      const token = await getToken();
      const payload =
        place?.id || place?.place_id
          ? { placeId: place.id || place.place_id, date }
          : { placeData: place, date };

      await axios.post(`${API_URL}/api/trips/${trip._id}/itinerary`, payload, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      await fetchTrips();
      closeModal();
    } catch (e: any) {
      console.error("Error adding place to Itinerary", e);
      setSearchError(getErrorMessage(e, "Failed to add place to itinerary"));
    }
  };

  const renderExpensesTab = () => {
    const total = expenses.reduce(
      (sum, expense) => sum + (Number(expense.price ?? expense.amount) || 0),
      0,
    );

    const handleDeleteExpense = (expenseId: string) => {
      setExpenses((prev) => prev.filter((expense) => expense.id !== expenseId));
    };

    return (
      <ScrollView className="px-4 pt-4 bg-white">
        <View className="mb-6">
          <Text className="text-2xl font-extrabold">Budget</Text>
          <Text className="text-sm text-gray-500 mb-4">
            Track your expenses for this trip
          </Text>
          <View className="bg-gray-100 p-4 rounded-lg mb-4">
            <Text className="text-lg font-semibold">
              Total: ₵ {total.toFixed(2)}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => {
              setModalMode("expense");
              setModalVisible(true);
            }}
            className="bg-blue-500 p-3 rounded-lg items-center"
          >
            <Text className="text-white font-medium">Add New Expense</Text>
          </TouchableOpacity>
        </View>
        {expenses?.map((expense, index) => (
          <View className="mb-4 bg-gray-50 rounded-lg p-3 shadow" key={index}>
            <View className="flex-row justify-between">
              <Text className="text-sm font-semibold">
                {expense.description}
              </Text>
              <Text className="text-xs text-gray-500">{expense.category}</Text>
              <Text className="text-xs text-gray-500">
                Paid By : {expense.paidBy}
              </Text>
              <Text className="text-xs text-gray-500">
                Split Option : {expense.splitOption}
              </Text>
            </View>
            <View className="items-end">
              <Text className="text-sm font-semibold">
                ₵{(expense.price || expense.amount || 0).toFixed(2)}
              </Text>
              <Text className="text-xs text-gray-500">
                {dayjs(expense.date).format("MMM D YYYY")}
              </Text>
            </View>
            <View className="flex-row justify-end mt-2 space-x-2">
              <TouchableOpacity
                onPress={() => {
                  setEditExpense(expense);
                  setExpenseForm({
                    description: expense.description,
                    category: expense.category,
                    amount: (expense.price || expense.amount || 0).toString(),
                    paidBy: expense.paidBy,
                    splitOption: expense.splitOption,
                  });
                  setModalMode("editExpense");
                  setModalVisible(true);
                }}
                className="bg-blue-100 p-2 rounded"
              >
                <Ionicons name="pencil" size={16} color="#2563eb" />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => handleDeleteExpense(expense.id)}
                className="bg-red-100 p-2 rounded ml-2"
              >
                <Ionicons name="trash" size={16} color="#ef4444" />
              </TouchableOpacity>
            </View>
          </View>
        ))}
      </ScrollView>
    );
  };

  const resetExpenseForm = () =>
    setExpenseForm({
      description: "",
      category: "",
      amount: "",
      paidBy: "",
      splitOption: "Don't Split",
    });

  // Returns the amount as a number, or null (and shows an error) if the form is invalid
  const validateExpense = () => {
    if (!expenseForm.description.trim()) {
      setExpenseError("Please enter a description");
      return null;
    }
    const amount = parseFloat(expenseForm.amount.replace(",", "."));
    if (!Number.isFinite(amount) || amount <= 0) {
      setExpenseError("Please enter a valid amount");
      return null;
    }
    setExpenseError("");
    return amount;
  };

  const handleAddExpense = () => {
    const amount = validateExpense();
    if (amount === null) return;

    const newExpense = {
      id: Date.now().toString(),
      ...expenseForm,
      amount,
      price: amount,
      date: dayjs().format("YYYY-MM-DD"),
    };

    setExpenses((prev) => [...prev, newExpense]);
    resetExpenseForm();
    closeModal();
  };

  const handleEditExpense = () => {
    if (!editExpense) return;
    const amount = validateExpense();
    if (amount === null) return;

    setExpenses((prev) =>
      prev.map((e) =>
        e.id === editExpense.id
          ? {
              ...e,
              description: expenseForm.description,
              category: expenseForm.category,
              amount,
              price: amount,
              paidBy: expenseForm.paidBy,
              splitOption: expenseForm.splitOption,
            }
          : e,
      ),
    );
    setEditExpense(null);
    resetExpenseForm();
    closeModal();
  };

  return (
    <SafeAreaView className="flex-1 bg-gray-50" edges={["top"]}>
      {/* Header */}
      <View className="relative w-full h-48">
        <Image
          className="w-full h-full"
          resizeMode="cover"
          source={{
            uri: trip?.background || "https://via.placeholder.com/600x300",
          }}
        />
        <View className="absolute inset-0 bg-black/30" />

        <TouchableOpacity
          onPress={() => navigation.goBack()}
          className="absolute top-4 left-4 w-10 h-10 rounded-full bg-white/90 items-center justify-center shadow"
        >
          <Ionicons name="arrow-back" color="#000" size={22} />
        </TouchableOpacity>

        {/* Floating trip card */}
        <View className="absolute -bottom-10 left-4 right-4 bg-white p-4 rounded-2xl shadow-lg flex-row justify-between items-center">
          <View className="flex-1 pr-3">
            <Text className="text-lg font-bold text-gray-900" numberOfLines={1}>
              Trip to {trip?.tripName}
            </Text>
            <View className="flex-row items-center mt-1">
              <Ionicons name="calendar-outline" size={14} color="#6B7280" />
              <Text className="text-sm text-gray-500 ml-1">{dateRange}</Text>
            </View>
          </View>
          <View className="items-center">
            <Image
              source={{
                uri:
                  user?.imageUrl ||
                  "https://randomuser.me/api/portraits/women/1.jpg",
              }}
              className="w-9 h-9 rounded-full mb-1.5"
            />
            <TouchableOpacity className="bg-black rounded-full px-3 py-1">
              <Text className="text-white text-xs font-medium">Share</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>

      {/* Tabs */}
      <View className="flex-row px-4 mt-14 border-b border-gray-200 bg-gray-50">
        {TABS.map((tab) => {
          const active = selectedTab === tab;
          return (
            <TouchableOpacity
              key={tab}
              onPress={() => setSelectedTab(tab)}
              className={`mr-6 pb-2 ${active ? "border-b-2 border-orange-500" : ""}`}
            >
              <Text
                className={`text-sm ${active ? "font-semibold text-orange-500" : "text-gray-500"}`}
              >
                {tab}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Content */}
      {error ? (
        <Text className="mx-4 mt-2 text-sm font-bold text-red-600">
          {error}
        </Text>
      ) : null}
      {selectedTab === "Overview" && renderOverview()}
      {selectedTab === "Explore" && (
        <ExploreTab trip={trip} onPlaceAdded={fetchTrips} />
      )}

      {selectedTab == "Itinerary" && renderItineraryTab()}
      {selectedTab == "$" && renderExpensesTab()}

      {/* Floating action buttons */}
      <View className="absolute right-4 bottom-10 items-end">
        <TouchableOpacity
          onPress={() =>
            navigation.navigate("AIChat", {
              location: trip?.tripName,
            })
          }
          className="w-12 h-12 rounded-full bg-purple-600 items-center justify-center shadow-lg"
        >
          <MaterialIcons name="auto-awesome" size={24} color="#fff" />
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() =>
            navigation.navigate("Map", {
              // placesToVisit (with an s) is the field the server saves
              places: placesToVisit,
              destinationCoordinates: trip?.destinationCoordinates,
              destinationName: trip?.tripName,
            })
          }
          className="w-12 h-12 rounded-full bg-black items-center justify-center mt-3 shadow-lg"
        >
          <Ionicons name="map" size={22} color="#fff" />
        </TouchableOpacity>
        <TouchableOpacity className="w-14 h-14 rounded-full bg-orange-500 items-center justify-center mt-3 shadow-lg">
          <Ionicons name="add" size={28} color="#fff" />
        </TouchableOpacity>
      </View>

      {/* Place search modal */}
      <Modal
        visible={modalVisible}
        animationType="slide"
        transparent
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={closeModal}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          className="flex-1 justify-end"
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close place search"
            className="absolute inset-0 bg-black/50"
            onPress={closeModal}
          />
          {(modalMode === "place" || modalMode === "ai") && (
            <View className="bg-white p-4 rounded-t-2xl h-[60%]">
              <View className="flex-row items-center mb-3">
                <Text className="flex-1 text-base font-semibold text-gray-900">
                  {modalMode === "ai"
                    ? "AI suggested places"
                    : selectedDate
                      ? `Add Place to ${dayjs(selectedDate).format("ddd D/M")}`
                      : "Search for a place"}
                </Text>
                <TouchableOpacity onPress={closeModal}>
                  <Ionicons name="close" size={24} color="#374151" />
                </TouchableOpacity>
              </View>

              <View className="flex-row items-center bg-gray-50 border border-gray-300 rounded-xl px-3 mb-3">
                <Ionicons name="search" size={18} color="#6B7280" />
                <TextInput
                  className="flex-1 h-11 ml-2 text-sm text-gray-900"
                  placeholder="Search for a place"
                  placeholderTextColor="#9CA3AF"
                  value={query}
                  onChangeText={setQuery}
                  autoFocus={modalMode !== "ai"}
                  autoCorrect={false}
                  returnKeyType="search"
                />
                {searching ? (
                  <ActivityIndicator size="small" color="#9CA3AF" />
                ) : null}
              </View>

              {searchError ? (
                <Text className="text-red-500 text-sm mb-3">{searchError}</Text>
              ) : null}

              <FlatList
                data={suggestions}
                keyExtractor={(item) => item.placeId}
                keyboardShouldPersistTaps="handled"
                renderItem={({ item }) => (
                  <TouchableOpacity
                    className="flex-row items-center py-3 border-b border-gray-100"
                    onPress={() => handleAddPlace(item.placeId)}
                    disabled={searching}
                  >
                    <Ionicons
                      name="location-outline"
                      size={18}
                      color="#6B7280"
                    />
                    <Text className="ml-3 flex-1 text-sm text-gray-800">
                      {item.text}
                    </Text>
                  </TouchableOpacity>
                )}
                ListEmptyComponent={
                  query.trim().length >= 3 && !searching && !searchError ? (
                    <Text className="text-gray-500 text-center mt-6">
                      No places found
                    </Text>
                  ) : modalMode == "place" && selectedTab == "Itinerary" ? (
                    <>
                      <Text className="text-lg font-semibold mt-2 mb-2">
                        {selectedDate
                          ? `add place to ${dayjs(selectedDate).format("ddd D/M")}`
                          : "Search for a place"}
                      </Text>

                      <Text className="text-sm font-semibold mt-2 mb-1">
                        Select Date
                      </Text>

                      <View className="flex-row flex-wrap items-center">
                        {generateTripData().map((date) => (
                          <TouchableOpacity
                            key={date.value}
                            onPress={() => setSelectedDate(date.value)}
                            className={`px-3 py-1.5 mr-2 mb-2 rounded-full border ${selectedDate === date.value ? "bg-blue-500 border-blue-500" : "bg-white border-gray-300"}`}
                          >
                            <Text
                              className={`text-xs font-medium ${selectedDate === date.value ? "text-white" : "text-gray-700"}`}
                            >
                              {date.label}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>

                      {placesToVisit.length > 0 && (
                        <View className="mt-2">
                          <Text className="text-sm font-semibold">
                            Previously Added Places
                          </Text>
                          {/* A bounded height: a flex-1 ScrollView collapses inside the list */}
                          <ScrollView
                            style={{ maxHeight: 240 }}
                            nestedScrollEnabled
                          >
                            {placesToVisit.map((place: any, index: number) => {
                              const thumb = getPhotoUrl(place?.photos?.[0]);
                              return (
                                <TouchableOpacity
                                  key={place?._id ?? index}
                                  onPress={() => {
                                    if (selectedDate) {
                                      handleAddPlaceToItinerary(
                                        place,
                                        selectedDate,
                                      );
                                    } else {
                                      setSearchError(
                                        "Please select a date to add this place",
                                      );
                                    }
                                  }}
                                  className="flex-row items-center p-2 border-b border-gray-200"
                                >
                                  {thumb ? (
                                    <Image
                                      source={{ uri: thumb }}
                                      className="w-12 h-12 rounded-md mr-2"
                                    />
                                  ) : (
                                    <View className="w-12 h-12 rounded-md mr-2 bg-gray-100 items-center justify-center">
                                      <Ionicons
                                        name="image-outline"
                                        size={18}
                                        color="#9CA3AF"
                                      />
                                    </View>
                                  )}
                                  <View className="flex-1">
                                    <Text
                                      className="text-sm font-medium text-gray-800"
                                      numberOfLines={1}
                                    >
                                      {place?.name}
                                    </Text>
                                    <Text
                                      className="text-xs text-gray-500"
                                      numberOfLines={1}
                                    >
                                      {place?.formatted_address}
                                    </Text>
                                  </View>
                                </TouchableOpacity>
                              );
                            })}
                          </ScrollView>
                        </View>
                      )}
                    </>
                  ) : modalMode == "ai" ? (
                    <>
                      <Text className="text-sm font-semibold mt-2 mb-1">
                        {selectedDate
                          ? `Add an AI suggested place to ${dayjs(selectedDate).format("ddd D/M")}`
                          : "Select a date, then tap a place"}
                      </Text>

                      <Text className="text-sm font-semibold mt-2 mb-1">
                        Select Date
                      </Text>
                      <View className="flex-row flex-wrap items-center">
                        {generateTripData().map((date) => (
                          <TouchableOpacity
                            key={date.value}
                            onPress={() => setSelectedDate(date.value)}
                            className={`px-3 py-1.5 mr-2 mb-2 rounded-full border ${selectedDate === date.value ? "bg-blue-500 border-blue-500" : "bg-white border-gray-300"}`}
                          >
                            <Text
                              className={`text-xs font-medium ${selectedDate === date.value ? "text-white" : "text-gray-700"}`}
                            >
                              {date.label}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>

                      <Text className="text-sm font-semibold mt-2">
                        AI Suggested Places
                      </Text>

                      {aiPlaces.length === 0 ? (
                        <Text className="text-gray-500 text-center mt-6">
                          No AI suggestions yet
                        </Text>
                      ) : (
                        // One list only, with a bounded height so it scrolls inside the sheet
                        <ScrollView
                          style={{ maxHeight: 240 }}
                          nestedScrollEnabled
                        >
                          {aiPlaces.map((place) => (
                            <TouchableOpacity
                              key={place.id}
                              onPress={() => {
                                if (selectedDate) {
                                  handleAddPlaceToItinerary(
                                    { id: place.id },
                                    selectedDate,
                                  );
                                } else {
                                  setSearchError(
                                    "Please select a date to add this place",
                                  );
                                }
                              }}
                              className="flex-row items-center p-2 border-b border-gray-200"
                            >
                              {/* AI suggestions have no photo yet, so show an icon instead */}
                              <View className="w-12 h-12 rounded-md mr-2 bg-orange-100 items-center justify-center">
                                <Ionicons
                                  name="location"
                                  size={20}
                                  color="#FF5722"
                                />
                              </View>
                              <View className="flex-1">
                                <Text
                                  className="text-sm font-semibold text-gray-800"
                                  numberOfLines={1}
                                >
                                  {place.name}
                                </Text>
                                {!!place.description && (
                                  <Text
                                    className="text-xs text-gray-600 mt-0.5"
                                    numberOfLines={2}
                                  >
                                    {place.description}
                                  </Text>
                                )}
                                {!!place.address && (
                                  <Text
                                    className="text-xs text-gray-400 mt-0.5"
                                    numberOfLines={1}
                                  >
                                    {place.address}
                                  </Text>
                                )}
                              </View>
                            </TouchableOpacity>
                          ))}
                        </ScrollView>
                      )}
                    </>
                  ) : undefined
                }
              />
            </View>
          )}

          {(modalMode === "expense" || modalMode === "editExpense") && (
            <View className="bg-white rounded-t-2xl h-[80%]">
              {/* Header stays fixed while the form scrolls */}
              <View className="flex-row items-center px-4 pt-4 pb-3 border-b border-gray-100">
                <Text className="flex-1 text-lg font-semibold text-gray-900">
                  {modalMode === "editExpense"
                    ? "Edit expense"
                    : "Add new expense"}
                </Text>
                <TouchableOpacity onPress={closeModal}>
                  <Ionicons name="close" size={24} color="#374151" />
                </TouchableOpacity>
              </View>

              {/* One scroll area for every field. The large bottom padding lets the
                  last inputs scroll up above the keyboard. */}
              <ScrollView
                className="flex-1"
                contentContainerStyle={{ padding: 16, paddingBottom: 240 }}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                <Text className="text-sm font-medium text-gray-700 mb-2">
                  Description
                </Text>
                <TextInput
                  value={expenseForm.description}
                  onChangeText={(text) =>
                    setExpenseForm({ ...expenseForm, description: text })
                  }
                  placeholder="What was it for?"
                  placeholderTextColor="#9CA3AF"
                  className="bg-gray-100 px-4 py-3 rounded-xl mb-5 text-base text-gray-900"
                />

                <Text className="text-sm font-medium text-gray-700 mb-2">
                  Category
                </Text>
                <View className="flex-row flex-wrap mb-3">
                  {categories.map((category) => {
                    const selected = expenseForm.category === category;
                    return (
                      <TouchableOpacity
                        key={category}
                        onPress={() =>
                          setExpenseForm({ ...expenseForm, category })
                        }
                        className={`px-3 py-1.5 mr-2 mb-2 rounded-full border ${
                          selected
                            ? "bg-blue-500 border-blue-500"
                            : "bg-white border-gray-300"
                        }`}
                      >
                        <Text
                          className={`text-xs font-medium ${
                            selected ? "text-white" : "text-gray-700"
                          }`}
                        >
                          {category}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text className="text-sm font-medium text-gray-700 mb-2 mt-2">
                  Amount
                </Text>
                <View className="flex-row items-center bg-gray-100 rounded-xl px-4 mb-5">
                  <Text className="text-base text-gray-500 mr-2">₵</Text>
                  <TextInput
                    value={expenseForm.amount}
                    onChangeText={(text) =>
                      setExpenseForm({ ...expenseForm, amount: text })
                    }
                    placeholder="0.00"
                    placeholderTextColor="#9CA3AF"
                    keyboardType="decimal-pad"
                    className="flex-1 py-3 text-base text-gray-900"
                  />
                </View>

                <Text className="text-sm font-medium text-gray-700 mb-2">
                  Paid by
                </Text>
                <TextInput
                  value={expenseForm.paidBy}
                  onChangeText={(text) =>
                    setExpenseForm({ ...expenseForm, paidBy: text })
                  }
                  placeholder="Who paid?"
                  placeholderTextColor="#9CA3AF"
                  className="bg-gray-100 px-4 py-3 rounded-xl mb-5 text-base text-gray-900"
                />

                <Text className="text-sm font-medium text-gray-700 mb-2">
                  Split
                </Text>
                <View className="flex-row flex-wrap">
                  {splitOptions.map((option) => {
                    const selected = expenseForm.splitOption === option.value;
                    return (
                      <TouchableOpacity
                        key={option.value}
                        onPress={() =>
                          setExpenseForm({
                            ...expenseForm,
                            splitOption: option.value,
                          })
                        }
                        className={`px-3 py-1.5 mr-2 mb-2 rounded-full border ${
                          selected
                            ? "bg-blue-500 border-blue-500"
                            : "bg-white border-gray-300"
                        }`}
                      >
                        <Text
                          className={`text-xs font-medium ${
                            selected ? "text-white" : "text-gray-700"
                          }`}
                        >
                          {option.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </ScrollView>

              {expenseError ? (
                <Text className="text-red-500 text-sm text-center mt-2">
                  {expenseError}
                </Text>
              ) : null}

              <TouchableOpacity
                onPress={
                  modalMode === "editExpense"
                    ? handleEditExpense
                    : handleAddExpense
                }
                style={{
                  marginBottom:
                    Math.max(
                      insets.bottom,
                      Platform.OS === "android" ? 40 : 16,
                    ) + 16,
                }}
                className="bg-blue-500 p-3 rounded-lg items-center mx-4 mt-2"
              >
                <Text className="text-white font-medium">
                  {modalMode === "editExpense" ? "Save Changes" : "Add Expense"}
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
};

export default PlanTripScreen;
