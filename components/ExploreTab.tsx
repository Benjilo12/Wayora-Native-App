import {
  ActivityIndicator,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import React, { useCallback, useEffect, useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "@clerk/expo";
import axios from "axios";
import { API_URL } from "../config/api";
import { askGemini } from "../services/gemini";

// A place suggested by Gemini and matched to a real Google place id
type ExplorePlace = {
  id: string; // Google place id
  name: string;
  description: string;
  address: string;
};

type Category = {
  key: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  prompt: string; // what Gemini is asked for
  bg: string; // icon circle background
  color: string; // icon colour
};

const CATEGORIES: Category[] = [
  {
    key: "top",
    label: "Top sights",
    icon: "star",
    prompt: "top attractions and landmarks",
    bg: "bg-amber-100",
    color: "#D97706",
  },
  {
    key: "food",
    label: "Food & drink",
    icon: "restaurant",
    prompt: "best restaurants, local food spots and cafes",
    bg: "bg-orange-100",
    color: "#EA580C",
  },
  {
    key: "nature",
    label: "Nature",
    icon: "leaf",
    prompt: "parks, waterfalls, beaches and outdoor nature spots",
    bg: "bg-emerald-100",
    color: "#059669",
  },
  {
    key: "culture",
    label: "History & culture",
    icon: "business",
    prompt: "museums, historic sites and cultural experiences",
    bg: "bg-purple-100",
    color: "#7C3AED",
  },
  {
    key: "nightlife",
    label: "Nightlife",
    icon: "musical-notes",
    prompt: "bars, clubs and nightlife venues",
    bg: "bg-fuchsia-100",
    color: "#C026D3",
  },
  {
    key: "shopping",
    label: "Shopping",
    icon: "bag-handle",
    prompt: "markets and shopping areas",
    bg: "bg-pink-100",
    color: "#DB2777",
  },
];

// Ideas are kept for the whole app session, so switching tabs or categories
// doesn't call Gemini (and Google) again
const ideaCache: Record<string, ExplorePlace[]> = {};

// Asks Gemini for places, then matches each one to a real Google place id through
// the server's autocomplete route (so no Google key is needed in the app)
const getPlaceSuggestions = async (
  destination: string,
  topic: string,
  count = 6,
): Promise<ExplorePlace[]> => {
  const reply = await askGemini({
    system: `You are a travel assistant for ${destination}. Return a JSON array of ${count} objects, each a real place in or near ${destination}. Each object must have exactly these fields: "name" (string), "description" (string, 25-40 words), "address" (string). Return only valid JSON, with no markdown or extra text.`,
    prompt: `List ${count} ${topic} in ${destination} in JSON format.`,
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
  } catch {
    throw new Error("The AI response was not valid JSON");
  }
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error("The AI response had no places in it");
  }

  const resolved = await Promise.all(
    parsed.map(async (item: any): Promise<ExplorePlace | null> => {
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
        console.log("Could not match a Google place for", name, lookupError);
        return null;
      }
    }),
  );

  const found = resolved.filter((p): p is ExplorePlace => p !== null);
  if (found.length === 0) {
    throw new Error("None of the suggestions could be matched to a place");
  }
  return found;
};

type Props = {
  trip: any;
  // Called after a place is saved, so the screen can reload the trip
  onPlaceAdded?: () => Promise<void> | void;
};

const ExploreTab = ({ trip, onPlaceAdded }: Props) => {
  const { getToken } = useAuth();
  const [categoryKey, setCategoryKey] = useState(CATEGORIES[0].key);
  const [ideas, setIdeas] = useState<Record<string, ExplorePlace[]>>({});
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [addingId, setAddingId] = useState<string | null>(null);
  const [addedIds, setAddedIds] = useState<string[]>([]);

  const destination = trip?.tripName || "a popular destination";
  const category =
    CATEGORIES.find((c) => c.key === categoryKey) ?? CATEGORIES[0];
  const cacheKeyFor = (key: string) => `${trip?._id ?? destination}|${key}`;

  const places =
    ideas[categoryKey] ?? ideaCache[cacheKeyFor(categoryKey)] ?? [];
  const isLoading = loadingKey === categoryKey;

  const loadIdeas = useCallback(
    async (key: string, force = false) => {
      const cat = CATEGORIES.find((c) => c.key === key);
      if (!cat) return;

      const cacheKey = `${trip?._id ?? destination}|${key}`;
      setError("");

      if (!force && ideaCache[cacheKey]) {
        setIdeas((prev) => ({ ...prev, [key]: ideaCache[cacheKey] }));
        return;
      }

      setLoadingKey(key);
      try {
        const found = await getPlaceSuggestions(destination, cat.prompt);
        ideaCache[cacheKey] = found;
        setIdeas((prev) => ({ ...prev, [key]: found }));
      } catch (e) {
        console.log("Error loading explore ideas", e);
        setError(e instanceof Error ? e.message : "Could not load ideas");
      } finally {
        setLoadingKey((prev) => (prev === key ? null : prev));
      }
    },
    [trip?._id, destination],
  );

  // Load the ideas for the selected category (from the cache when we already have them)
  useEffect(() => {
    loadIdeas(categoryKey);
  }, [categoryKey, loadIdeas]);

  const addToTrip = async (place: ExplorePlace) => {
    if (addingId || !trip?._id) return;
    try {
      setAddingId(place.id);
      setError("");

      const token = await getToken();
      await axios.post(
        `${API_URL}/api/trips/${trip._id}/places`,
        { placeId: place.id },
        { headers: { Authorization: `Bearer ${token}` } },
      );

      setAddedIds((prev) => [...prev, place.id]);
      await onPlaceAdded?.();
    } catch (e) {
      console.log("Error adding explore place", e);
      setError(
        axios.isAxiosError(e)
          ? (e.response?.data?.error ?? "Could not add this place")
          : "Could not add this place",
      );
    } finally {
      setAddingId(null);
    }
  };

  return (
    <ScrollView
      className="flex-1 bg-gray-50"
      contentContainerStyle={{ paddingBottom: 140 }}
      showsVerticalScrollIndicator={false}
    >
      {/* Intro */}
      <View className="px-4 pt-4">
        <Text className="text-2xl font-extrabold text-gray-900">
          Explore {destination}
        </Text>
        <Text className="text-sm text-gray-500 mt-1 mb-4">
          Ideas for things to do, picked by AI. Tap Add to save one to your
          trip.
        </Text>
      </View>

      {/* Category chips */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0 }}
        contentContainerStyle={{ paddingHorizontal: 16 }}
        className="mb-4"
      >
        {CATEGORIES.map((item) => {
          const selected = item.key === categoryKey;
          return (
            <TouchableOpacity
              key={item.key}
              onPress={() => setCategoryKey(item.key)}
              activeOpacity={0.8}
              className={`flex-row items-center px-4 py-2 mr-2 rounded-full border ${
                selected
                  ? "bg-orange-500 border-orange-500"
                  : "bg-white border-gray-200"
              }`}
            >
              <Ionicons
                name={item.icon}
                size={14}
                color={selected ? "#FFFFFF" : "#6B7280"}
              />
              <Text
                className={`ml-1.5 text-sm font-semibold ${
                  selected ? "text-white" : "text-gray-700"
                }`}
              >
                {item.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      <View className="px-4">
        {/* Section header with refresh */}
        <View className="flex-row items-center justify-between mb-3">
          <Text className="text-base font-bold text-gray-900">
            {category.label}
          </Text>
          <TouchableOpacity
            onPress={() => loadIdeas(categoryKey, true)}
            disabled={isLoading}
            className="flex-row items-center"
          >
            <Ionicons
              name="refresh"
              size={16}
              color={isLoading ? "#D1D5DB" : "#3B82F6"}
            />
            <Text
              className={`ml-1 text-sm font-medium ${isLoading ? "text-gray-300" : "text-blue-500"}`}
            >
              New ideas
            </Text>
          </TouchableOpacity>
        </View>

        {/* Error banner */}
        {error ? (
          <View className="flex-row items-center bg-red-50 border border-red-100 rounded-xl p-3 mb-3">
            <Ionicons name="alert-circle" size={18} color="#EF4444" />
            <Text className="flex-1 text-sm text-red-600 ml-2">{error}</Text>
            {places.length === 0 && (
              <TouchableOpacity onPress={() => loadIdeas(categoryKey, true)}>
                <Text className="text-sm font-semibold text-red-600 ml-2">
                  Try again
                </Text>
              </TouchableOpacity>
            )}
          </View>
        ) : null}

        {/* Loading placeholders */}
        {isLoading && places.length === 0 ? (
          <View>
            <View className="flex-row items-center mb-3">
              <ActivityIndicator size="small" color="#F97316" />
              <Text className="text-sm text-gray-500 ml-2">
                Finding ideas for you...
              </Text>
            </View>
            {[0, 1, 2].map((i) => (
              <View
                key={i}
                className="bg-white rounded-2xl p-4 mb-3 border border-gray-100"
              >
                <View className="flex-row items-center">
                  <View className="w-11 h-11 rounded-full bg-gray-100 mr-3" />
                  <View className="flex-1">
                    <View className="h-4 w-2/3 rounded bg-gray-100" />
                    <View className="h-3 w-1/2 rounded bg-gray-100 mt-2" />
                  </View>
                </View>
                <View className="h-3 w-full rounded bg-gray-100 mt-4" />
                <View className="h-3 w-5/6 rounded bg-gray-100 mt-2" />
              </View>
            ))}
          </View>
        ) : null}

        {/* Idea cards */}
        {places.map((place) => {
          const added = addedIds.includes(place.id);
          const adding = addingId === place.id;

          return (
            <View
              key={place.id}
              className="bg-white rounded-2xl p-4 mb-3 shadow-sm border border-gray-100"
            >
              <View className="flex-row items-start">
                <View
                  className={`w-11 h-11 rounded-full items-center justify-center mr-3 ${category.bg}`}
                >
                  <Ionicons
                    name={category.icon}
                    size={20}
                    color={category.color}
                  />
                </View>
                <View className="flex-1">
                  <Text
                    className="text-base font-semibold text-gray-900"
                    numberOfLines={2}
                  >
                    {place.name}
                  </Text>
                  {!!place.address && (
                    <View className="flex-row items-center mt-0.5">
                      <Ionicons
                        name="location-outline"
                        size={12}
                        color="#9CA3AF"
                      />
                      <Text
                        className="text-xs text-gray-400 ml-1 flex-1"
                        numberOfLines={1}
                      >
                        {place.address}
                      </Text>
                    </View>
                  )}
                </View>
              </View>

              {!!place.description && (
                <Text
                  className="text-sm text-gray-600 leading-5 mt-3"
                  numberOfLines={4}
                >
                  {place.description}
                </Text>
              )}

              <View className="flex-row justify-end mt-3">
                {added ? (
                  <View className="flex-row items-center bg-green-100 rounded-full px-4 py-2">
                    <Ionicons name="checkmark" size={16} color="#16A34A" />
                    <Text className="text-sm font-semibold text-green-700 ml-1">
                      Added
                    </Text>
                  </View>
                ) : (
                  <TouchableOpacity
                    onPress={() => addToTrip(place)}
                    disabled={!!addingId}
                    activeOpacity={0.8}
                    className={`flex-row items-center rounded-full px-4 py-2 ${
                      addingId && !adding ? "bg-orange-300" : "bg-orange-500"
                    }`}
                  >
                    {adding ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : (
                      <Ionicons name="add" size={16} color="#fff" />
                    )}
                    <Text className="text-sm font-semibold text-white ml-1">
                      {adding ? "Adding..." : "Add to trip"}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          );
        })}
      </View>
    </ScrollView>
  );
};

export default ExploreTab;
