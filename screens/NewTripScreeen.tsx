import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import React, { useEffect, useRef, useState } from "react";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useNavigation } from "@react-navigation/native";
import dayjs from "dayjs";
import { Calendar, DateData } from "react-native-calendars";
import { useUser } from "@clerk/expo";
import axios from "axios";

// Put these in the root .env file, then restart with: npx expo start -c
//   EXPO_PUBLIC_GOOGLE_PLACES_API_KEY=your_new_key
//   EXPO_PUBLIC_API_URL=http://YOUR_COMPUTER_LAN_IP:8082
const GOOGLE_API_KEY = "AIzaSyBD3yH-z5HlXSwAOT_95qmAEp67PwGe83o";
// "localhost" does not work on a physical phone, and the Android emulator needs 10.0.2.2
const API_URL = process.env.EXPO_PUBLIC_API_URL ?? "http://10.0.2.2:8082";
const PLACES_BASE = "https://places.googleapis.com/v1";
const PLACEHOLDER_IMAGE = "https://via.placeholder.com/150";

type TripDateRange = {
  startDate?: string;
  endDate?: string;
};

type Suggestion = {
  placeId: string;
  text: string;
};

type PlaceCoordinates = {
  lat: number;
  lng: number;
};

// Session tokens group autocomplete requests + the final details call into one billed session
const newSessionToken = () =>
  "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });

// Logs Google's real error and returns a readable message
const describeError = async (res: Response) => {
  const text = await res.text();
  console.log("Places API error", res.status, text);
  try {
    return JSON.parse(text)?.error?.message ?? `Request failed (${res.status})`;
  } catch {
    return `Request failed (${res.status})`;
  }
};

const NewTripScreen = () => {
  const [calendarVisible, setCalendarVisible] = useState(false);
  const [searchVisible, setSearchVisible] = useState(false);
  const [selectedRange, setSelectedRange] = useState<TripDateRange>({});
  const [chosenLocation, setChosenLocation] = useState("");
  const [destinationCoordinates, setDestinationCoordinates] =
    useState<PlaceCoordinates>();
  const [background, setBackground] = useState(PLACEHOLDER_IMAGE);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");

  // Place search state
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const sessionToken = useRef(newSessionToken());
  const requestCounter = useRef(0);

  const navigation = useNavigation<any>();
  const { user } = useUser();

  const today = dayjs().format("YYYY-MM-DD");

  const getMarkedDates = () => {
    const marks: any = {};

    const { startDate, endDate } = selectedRange;
    if (startDate && !endDate) {
      marks[startDate] = {
        startingDay: true,
        endingDay: true,
        color: "#2196F3",
        textColor: "white",
      };
    } else if (startDate && endDate) {
      let curr = dayjs(startDate);
      const end = dayjs(endDate);

      while (curr.isBefore(end) || curr.isSame(end)) {
        const formatted = curr.format("YYYY-MM-DD");
        marks[formatted] = {
          color: "#2196F3",
          textColor: "white",
          ...(formatted === startDate && { startingDay: true }),
          ...(formatted === endDate && { endingDay: true }),
        };
        curr = curr.add(1, "day");
      }
    }
    return marks;
  };

  const handleDayPress = (day: DateData) => {
    const selected = day.dateString;
    if (
      !selectedRange.startDate ||
      (selectedRange.startDate && selectedRange.endDate)
    ) {
      setSelectedRange({ startDate: selected });
    } else if (dayjs(selected).isBefore(selectedRange.startDate)) {
      setSelectedRange({ startDate: selected });
    } else {
      setSelectedRange({ ...selectedRange, endDate: selected });
    }
  };

  const onSaveDates = () => {
    setCalendarVisible(false);
  };

  // ---------- Place search (Places API New, called directly) ----------

  const closeSearch = () => {
    requestCounter.current += 1; // ignore any in-flight responses
    setSearchVisible(false);
    setQuery("");
    setSuggestions([]);
    setSearchError("");
    setSearching(false);
    sessionToken.current = newSessionToken(); // fresh session for the next search
  };

  // Debounced autocomplete: waits 300 ms and needs 3+ characters
  useEffect(() => {
    if (!searchVisible) return;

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

        const res = await fetch(`${PLACES_BASE}/places:autocomplete`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Goog-Api-Key": GOOGLE_API_KEY!,
          },
          body: JSON.stringify({
            input: text,
            languageCode: "en",
            sessionToken: sessionToken.current,
          }),
        });

        if (!res.ok) {
          const message = await describeError(res);
          if (requestId === requestCounter.current) setSearchError(message);
          return;
        }

        const data = await res.json();
        if (requestId !== requestCounter.current) return;

        const results: Suggestion[] = (data.suggestions ?? [])
          .filter((s: any) => s.placePrediction)
          .map((s: any) => ({
            placeId: s.placePrediction.placeId,
            text: s.placePrediction.text?.text ?? "",
          }));
        setSuggestions(results);
      } catch (e) {
        console.log("Places network error", e);
        if (requestId === requestCounter.current) {
          setSearchError("Network error. Check your internet connection.");
        }
      } finally {
        if (requestId === requestCounter.current) setSearching(false);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [query, searchVisible]);

  const handleSelectSuggestion = async (item: Suggestion) => {
    try {
      setSearching(true);
      setSearchError("");
      setDestinationCoordinates(undefined);

      const res = await fetch(
        `${PLACES_BASE}/places/${item.placeId}?sessionToken=${sessionToken.current}`,
        {
          headers: {
            "X-Goog-Api-Key": GOOGLE_API_KEY!,
            "X-Goog-FieldMask": "formattedAddress,location,photos",
          },
        },
      );

      if (!res.ok) {
        // The photo is optional, so still accept the place the user picked
        await describeError(res);
        setChosenLocation(item.text);
        setBackground(PLACEHOLDER_IMAGE);
        closeSearch();
        return;
      }

      const data = await res.json();
      const photoName = data.photos?.[0]?.name;
      const location = data.location;

      setChosenLocation(data.formattedAddress || item.text);
      if (
        Number.isFinite(location?.latitude) &&
        Number.isFinite(location?.longitude)
      ) {
        setDestinationCoordinates({
          lat: location.latitude,
          lng: location.longitude,
        });
      }
      setBackground(
        photoName
          ? `${PLACES_BASE}/${photoName}/media?maxWidthPx=800&key=${GOOGLE_API_KEY}`
          : PLACEHOLDER_IMAGE,
      );
      closeSearch();
    } catch (e) {
      console.log("Places details network error", e);
      setChosenLocation(item.text);
      setBackground(PLACEHOLDER_IMAGE);
      closeSearch();
    }
  };

  // ---------- Create trip ----------

  const handleCreateTrip = async () => {
    try {
      setIsLoading(true);
      setError("");

      if (
        !chosenLocation ||
        !selectedRange.startDate ||
        !selectedRange.endDate
      ) {
        setError("Please select a location and date range");
        return;
      }

      const clerkUserId = user?.id;
      const email = user?.primaryEmailAddress?.emailAddress;
      if (!clerkUserId || !email) {
        setError("User not authenticated or email missing");
        return;
      }

      const tripData = {
        tripName: chosenLocation,
        destinationCoordinates,
        startDate: selectedRange.startDate,
        endDate: selectedRange.endDate,
        startDay: dayjs(selectedRange.startDate).format("dddd"),
        endDay: dayjs(selectedRange.endDate).format("dddd"),
        background, // rename to match your backend schema if needed
        clerkUserId,
        userDataId: {
          email,
          name: user?.fullName || "",
        },
      };

      const response = await axios.post(`${API_URL}/api/trips`, tripData);
      const createdTrip = response.data.trip;

      navigation.navigate("PlanTrip", { trip: createdTrip });
    } catch (e) {
      console.log("Error creating trip through", API_URL, e);
      setError(
        axios.isAxiosError(e) && e.response?.data?.error
          ? e.response.data.error
          : `Could not reach the API at ${API_URL}. Check that the server is running and reachable from the emulator.`,
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-white px-5">
      <View className="mt-2 mb-4">
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Ionicons name="close" color={"#000"} size={28} />
        </TouchableOpacity>
      </View>
      <Text className="text-2xl font-bold text-gray-900 mb-1">
        Plan a new trip
      </Text>
      <Text className="text-base text-gray-500 mb-6">
        Build an itinerary and map out your upcoming travel plan
      </Text>

      <TouchableOpacity
        className="border border-gray-300 rounded-xl px-4 py-3 mb-4"
        onPress={() => setSearchVisible(true)}
      >
        <Text className="text-sm font-semibold text-gray-700 mb-1">
          Where to?
        </Text>
        <Text className="text-base text-gray-500">
          {chosenLocation || "E.g Tamale, Ho, Kumasi"}
        </Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => setCalendarVisible(true)}
        className="flex-row border border-gray-300 rounded-xl px-4 py-3 justify-between mb-4"
      >
        <View className="flex-1 mr-2">
          <Text className="text-sm font-semibold text-gray-700 mb-1">
            Dates
          </Text>
          <View className="flex-row items-center">
            <Ionicons name="calendar" color={"#000"} size={16} />
            <Text className="text-sm text-gray-400 ml-1">
              {selectedRange.startDate
                ? dayjs(selectedRange.startDate).format("MMM D")
                : "Start Date"}
            </Text>
          </View>
        </View>
        <View className="flex-1 ml-2">
          <Text className="text-sm font-semibold text-gray-700 mb-1 opacity-0">
            .
          </Text>
          <View className="flex-row items-center">
            <Ionicons name="calendar" color={"#000"} size={16} />
            <Text className="text-sm text-gray-400 ml-1">
              {selectedRange.endDate
                ? dayjs(selectedRange.endDate).format("MMM D")
                : "End Date"}
            </Text>
          </View>
        </View>
      </TouchableOpacity>

      <View className="flex-row justify-between items-center mb-8">
        <TouchableOpacity>
          <Text className="text-sm text-gray-600 font-medium">
            + Invite a trip mate
          </Text>
        </TouchableOpacity>
        <TouchableOpacity className="flex-row items-center">
          <Ionicons name="people" size={16} color="#666" />
          <Text className="ml-1 text-sm text-gray-600 font-medium">
            Friends
          </Text>
          <Ionicons name="chevron-down" size={16} color="#666" />
        </TouchableOpacity>
      </View>

      {error ? (
        <Text className="text-red-500 text-sm mb-4">{error}</Text>
      ) : null}

      <TouchableOpacity
        className="bg-orange-500 rounded-full py-3 items-center mb-4"
        onPress={handleCreateTrip}
        disabled={isLoading}
      >
        {isLoading ? (
          <ActivityIndicator size={"small"} color="#fff" />
        ) : (
          <Text className="text-white font-semibold text-base">
            Start Planning
          </Text>
        )}
      </TouchableOpacity>

      <Text className="text-gray-500 text-center">
        Or see an example for{" "}
        <Text className="font-semibold text-gray-600">Cape Coast</Text>
      </Text>

      {/* Calendar modal */}
      <Modal
        visible={calendarVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setCalendarVisible(false)}
      >
        <View className="flex-1 justify-center items-center bg-black/60">
          <View className="bg-white rounded-2xl w-11/12">
            <Calendar
              markingType="period"
              markedDates={getMarkedDates()}
              onDayPress={handleDayPress}
              theme={{
                todayTextColor: "#2196F3",
                arrowColor: "#00BFFF",
                selectedDayTextColor: "#fff",
              }}
              minDate={today}
            />
            <Pressable
              onPress={onSaveDates}
              className="p-4 border-t border-gray-200 items-center"
            >
              <Text className="text-gray-700 font-semibold">Save</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Place search modal */}
      <Modal
        animationType="fade"
        visible={searchVisible}
        onRequestClose={closeSearch}
      >
        <SafeAreaView className="flex-1 bg-white pt-10 px-4">
          <View className="flex-row items-center mb-4">
            <TouchableOpacity className="mr-3" onPress={closeSearch}>
              <Ionicons name="arrow-back" size={24} color="#000" />
            </TouchableOpacity>
            <Text className="text-lg font-semibold text-gray-900">
              Search for a place
            </Text>
          </View>

          {!GOOGLE_API_KEY ? (
            <Text className="text-red-500">
              Missing EXPO_PUBLIC_GOOGLE_PLACES_API_KEY. Add it to the root .env
              file and restart with: npx expo start -c
            </Text>
          ) : (
            <>
              <View className="flex-row items-center bg-gray-100 rounded-full px-4 mb-3">
                <Ionicons name="search" size={18} color="#666" />
                <TextInput
                  className="flex-1 h-11 ml-2 text-base text-gray-800"
                  placeholder="Search for a place"
                  placeholderTextColor="#999"
                  value={query}
                  onChangeText={setQuery}
                  autoFocus
                  autoCorrect={false}
                  returnKeyType="search"
                />
                {searching ? (
                  <ActivityIndicator size="small" color="#999" />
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
                    onPress={() => handleSelectSuggestion(item)}
                  >
                    <Ionicons name="location-outline" size={18} color="#666" />
                    <Text className="ml-3 flex-1 text-base text-gray-800">
                      {item.text}
                    </Text>
                  </TouchableOpacity>
                )}
                ListEmptyComponent={
                  query.trim().length >= 3 && !searching && !searchError ? (
                    <Text className="text-gray-500 text-center mt-6">
                      No places found
                    </Text>
                  ) : undefined
                }
              />
            </>
          )}
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
};

export default NewTripScreen;
