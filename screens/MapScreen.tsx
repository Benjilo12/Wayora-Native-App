import {
  Dimensions,
  FlatList,
  Image,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Text,
  View,
} from "react-native";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRoute, type RouteProp } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import MapView, { Marker, Region } from "react-native-maps";
import type { HomeStackParamList } from "../navigation/HomeStack";
import { API_URL } from "../config/api";

// Coordinates as saved by the server (lat/lng) or as returned by Google (latitude/longitude)
type RawCoordinates = {
  lat?: number;
  lng?: number;
  latitude?: number;
  longitude?: number;
};

type Place = {
  _id?: string;
  id?: string;
  name?: string;
  briefDescription?: string;
  photos?: string[];
  formatted_address?: string;
  geometry?: {
    // models/trip.js saves "locations"; "location" is kept for older data
    locations?: RawCoordinates;
    location?: RawCoordinates;
  };
};

// What PlanTripScreen sends when it opens the map
type MapParams = {
  places?: unknown;
  destinationCoordinates?: RawCoordinates;
  destinationName?: string;
};

const EMPTY_PLACES: Place[] = [];

const { width } = Dimensions.get("window");
const CARD_WIDTH = width * 0.8;
const SPACING = 12;
const SNAP = CARD_WIDTH + SPACING;

// Centre of Ghana, used when there is nothing to show yet
const GHANA_REGION: Region = {
  latitude: 7.9465,
  longitude: -1.0232,
  latitudeDelta: 7,
  longitudeDelta: 5,
};

type Coords = { latitude: number; longitude: number };

// Turns raw coordinates into map coordinates.
// It rejects missing, non-numeric, out-of-range and 0,0 values.
const toCoords = (loc?: RawCoordinates | null): Coords | null => {
  const lat = Number(loc?.lat ?? loc?.latitude);
  const lng = Number(loc?.lng ?? loc?.longitude);

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  if (lat === 0 && lng === 0) return null; // places saved by the old broken route have 0,0

  return { latitude: lat, longitude: lng };
};

// Reads a place's coordinates. Every access is optional-chained, so a place
// with missing or partial geometry returns null instead of throwing.
const getCoords = (place?: Place | null): Coords | null =>
  toCoords(place?.geometry?.location ?? place?.geometry?.locations);

// New places store a photo reference name; older ones may store a full URL
const getPhotoUri = (photo?: string) => {
  if (!photo) return null;
  if (photo.startsWith("http")) return photo;
  return `${API_URL}/api/places/photo?name=${encodeURIComponent(photo)}`;
};

type MapPlace = { place: Place; coords: Coords };

const MapScreen = () => {
  const route = useRoute<RouteProp<HomeStackParamList, "Map">>();
  const params = (route.params ?? {}) as MapParams;
  const rawPlaces = (params.places as Place[] | undefined) ?? EMPTY_PLACES;
  const insets = useSafeAreaInsets();
  const [selectedIndex, setSelectedIndex] = useState(0);
  const mapRef = useRef<MapView>(null);
  const flatListRef = useRef<FlatList<MapPlace>>(null);

  // The trip's destination (the city or area the trip is to), if it has coordinates
  const destination = useMemo(
    () => toCoords(params.destinationCoordinates),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [params.destinationCoordinates],
  );

  // Keep only places that have usable coordinates
  const places: MapPlace[] = useMemo(
    () =>
      rawPlaces
        .map((place) => ({ place, coords: getCoords(place) }))
        .filter((item): item is MapPlace => item.coords !== null),
    [rawPlaces],
  );

  const received = rawPlaces.length; // places the trip has
  const located = places.length; // places that have a usable location
  const missing = received - located; // places without one

  // Development only: shows WHY a place can't be drawn. Look for "[Map] places" in Metro.
  useEffect(() => {
    if (!__DEV__) return;
    const firstMissing = rawPlaces.find((p) => !getCoords(p));
    console.log("[Map] places", {
      received,
      located,
      missing,
      hasDestination: !!destination,
      firstMissing: firstMissing
        ? { name: firstMissing.name, geometry: firstMissing.geometry ?? null }
        : null,
    });
  }, [rawPlaces, received, located, missing, destination]);

  // The cards sit on top of the map. zIndex + elevation keep them above the native map
  // on Android, and the bottom inset keeps them clear of the system navigation bar.
  const overlayStyle = {
    position: "absolute" as const,
    left: 0,
    right: 0,
    bottom: insets.bottom + 16,
    zIndex: 10,
    elevation: 10,
  };

  // Zooms the map so the destination and every place are visible
  const fitAll = () => {
    const all: Coords[] = [
      ...(destination ? [destination] : []),
      ...places.map((item) => item.coords),
    ];
    if (all.length === 0) return;

    if (all.length === 1) {
      mapRef.current?.animateToRegion(
        { ...all[0], latitudeDelta: 0.05, longitudeDelta: 0.05 },
        350,
      );
      return;
    }

    mapRef.current?.fitToCoordinates(all, {
      // Extra bottom padding keeps markers clear of the cards
      edgePadding: { top: 100, right: 60, bottom: 280, left: 60 },
      animated: true,
    });
  };

  const moveToPlace = (item?: MapPlace) => {
    if (!item) return;
    mapRef.current?.animateToRegion(
      { ...item.coords, latitudeDelta: 0.05, longitudeDelta: 0.05 },
      350,
    );
  };

  const onCardScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const index = Math.round(e.nativeEvent.contentOffset.x / SNAP);
    if (index !== selectedIndex && places[index]) {
      setSelectedIndex(index);
      moveToPlace(places[index]);
    }
  };

  // Tapping a marker selects it and brings its card into view
  const onMarkerPress = (index: number) => {
    setSelectedIndex(index);
    flatListRef.current?.scrollToOffset({
      offset: index * SNAP,
      animated: true,
    });
    moveToPlace(places[index]);
  };

  const initialCoords = destination ?? places[0]?.coords;

  // What to tell the user when there are no place cards to show
  const emptyTitle =
    received === 0
      ? "No places on this trip yet"
      : `${missing} ${missing === 1 ? "place has" : "places have"} no saved location`;
  const emptyText =
    received === 0
      ? "Add places from the Overview or Explore tab and they will show up here."
      : "They were probably saved before locations were fixed. Remove them and add them again.";

  return (
    <View className="flex-1">
      <MapView
        ref={mapRef}
        style={{ flex: 1, height: "100%" }}
        initialRegion={
          initialCoords
            ? { ...initialCoords, latitudeDelta: 0.5, longitudeDelta: 0.5 }
            : GHANA_REGION
        }
        onMapReady={fitAll}
      >
        {places.map((item, index) => {
          const selected = index === selectedIndex;
          return (
            <Marker
              // The key includes the selected state so the custom marker redraws when selected
              key={`${item.place._id ?? item.place.id ?? index}-${selected}`}
              coordinate={item.coords}
              onPress={() => onMarkerPress(index)}
            >
              <View
                style={{
                  backgroundColor: selected ? "#007AFF" : "#FF3B30",
                  padding: selected ? 10 : 6,
                  borderRadius: 20,
                  borderWidth: 2,
                  borderColor: "#fff",
                }}
              />
            </Marker>
          );
        })}

        {destination && (
          <Marker
            coordinate={destination}
            title={params.destinationName ?? "Trip destination"}
          >
            <View
              style={{
                backgroundColor: "#16A34A",
                padding: 10,
                borderRadius: 20,
                borderWidth: 2,
                borderColor: "#fff",
              }}
            />
          </Marker>
        )}
      </MapView>

      {/* Shown when only some of the places could be drawn */}
      {located > 0 && missing > 0 ? (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            top: insets.top + 12,
            left: 16,
            zIndex: 10,
            elevation: 10,
          }}
        >
          <View className="bg-white rounded-full px-3 py-1.5 shadow-md">
            <Text className="text-xs font-medium text-gray-700">
              Showing {located} of {received} places
            </Text>
          </View>
        </View>
      ) : null}

      {located === 0 ? (
        <View style={[overlayStyle, { paddingHorizontal: 16 }]}>
          <View className="flex-row items-center bg-white rounded-2xl p-4 shadow-lg">
            <View className="w-10 h-10 rounded-full bg-orange-100 items-center justify-center mr-3">
              <Ionicons
                name={received === 0 ? "location-outline" : "alert-circle"}
                size={20}
                color="#F97316"
              />
            </View>
            <View className="flex-1">
              <Text className="text-sm font-semibold text-gray-900">
                {emptyTitle}
              </Text>
              <Text className="text-xs text-gray-500 mt-0.5">{emptyText}</Text>
            </View>
          </View>
        </View>
      ) : (
        <View style={overlayStyle} pointerEvents="box-none">
          <FlatList
            ref={flatListRef}
            data={places}
            horizontal
            style={{ flexGrow: 0 }}
            showsHorizontalScrollIndicator={false}
            keyExtractor={(item, i) =>
              String(item.place._id ?? item.place.id ?? i)
            }
            snapToInterval={SNAP}
            snapToAlignment="start"
            decelerationRate="fast"
            scrollEventThrottle={16}
            contentContainerStyle={{ paddingHorizontal: SPACING }}
            onScroll={onCardScroll}
            renderItem={({ item }) => {
              const place = item.place;
              const photoUri = getPhotoUri(place.photos?.[0]);

              return (
                <View
                  className="bg-white rounded-2xl shadow-lg p-4"
                  style={{ width: CARD_WIDTH, marginRight: SPACING }}
                >
                  <Text
                    className="text-base font-semibold text-black"
                    numberOfLines={1}
                  >
                    {place.name || "Unknown place"}
                  </Text>
                  {place.briefDescription ? (
                    <Text
                      className="text-sm text-gray-500 mt-1"
                      numberOfLines={2}
                    >
                      {place.briefDescription}
                    </Text>
                  ) : null}
                  {photoUri ? (
                    <Image
                      source={{ uri: photoUri }}
                      className="h-24 w-full rounded-lg mt-2"
                      resizeMode="cover"
                    />
                  ) : null}
                  {place.formatted_address ? (
                    <Text
                      className="text-sm text-gray-400 mt-1"
                      numberOfLines={2}
                    >
                      {place.formatted_address}
                    </Text>
                  ) : null}
                </View>
              );
            }}
          />
        </View>
      )}
    </View>
  );
};

export default MapScreen;
