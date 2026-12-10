<<<<<<< HEAD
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

// The ONLY place this screen reads coordinates. Every access is optional-chained, so a place
// with missing or partial geometry returns null instead of throwing.
// It rejects missing, non-numeric, out-of-range and 0,0 values.
const getCoords = (place?: Place | null): Coords | null => {
  const loc = place?.geometry?.location ?? place?.geometry?.locations;
  const lat = Number(loc?.lat ?? loc?.latitude);
  const lng = Number(loc?.lng ?? loc?.longitude);

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  if (lat === 0 && lng === 0) return null; // saved by the old broken route

  return { latitude: lat, longitude: lng };
};

// New places store a photo reference name; older ones may store a full URL
const getPhotoUri = (photo?: string) => {
  if (!photo) return null;
  if (photo.startsWith("http")) return photo;
  return `${API_URL}/api/places/photo?name=${encodeURIComponent(photo)}`;
};

type MapPlace = { place: Place; coords: Coords };

const MapScreen = () => {
  // Use the navigator's own param list. The screen receives { places }, not { place }.
  const route = useRoute<RouteProp<HomeStackParamList, "Map">>();
  const rawPlaces =
    (route.params?.places as unknown as Place[] | undefined) ?? EMPTY_PLACES;
  const insets = useSafeAreaInsets();
  const [selectedIndex, setSelectedIndex] = useState(0);
  const mapRef = useRef<MapView>(null);
  const flatListRef = useRef<FlatList<MapPlace>>(null);

  // Keep only places that have usable coordinates
  const places: MapPlace[] = useMemo(
    () =>
      rawPlaces
        .map((place) => ({ place, coords: getCoords(place) }))
        .filter((item): item is MapPlace => item.coords !== null),
    [rawPlaces],
  );

  // DEBUG: delete this effect once the crash is found.
  // If "MapScreen (hardened) mounted" never appears in Metro, a DIFFERENT file is
  // registered as the Map screen, and the crash is coming from that file.
  useEffect(() => {
    console.log("MapScreen (hardened) mounted:", {
      received: rawPlaces.length,
      usable: places.length,
      firstGeometry: rawPlaces[0]?.geometry ?? null,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  const fitAll = () => {
    if (places.length === 0) return;

    if (places.length === 1) {
      mapRef.current?.animateToRegion(
        { ...places[0].coords, latitudeDelta: 0.05, longitudeDelta: 0.05 },
        350,
      );
      return;
    }

    mapRef.current?.fitToCoordinates(
      places.map((item) => item.coords),
      {
        // Extra bottom padding keeps markers clear of the cards
        edgePadding: { top: 100, right: 60, bottom: 280, left: 60 },
        animated: true,
      },
    );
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

=======
import { View } from "react-native";
import React, { useEffect, useMemo, useRef } from "react";
import { useRoute, type RouteProp } from "@react-navigation/native";
import MapView, { Marker } from "react-native-maps";
import type { HomeStackParamList } from "../navigation/HomeStack";

type Coordinates = {
  lat: number;
  lng: number;
};

type Place = {
  id?: string;
  geometry?: {
    locations?: Coordinates;
    location?: Coordinates;
  };
};

const getCoordinates = (place: Place) => {
  const location = place.geometry?.locations ?? place.geometry?.location;
  if (
    !location ||
    !Number.isFinite(location.lat) ||
    !Number.isFinite(location.lng)
  ) {
    return undefined;
  }

  return {
    latitude: location.lat,
    longitude: location.lng,
  };
};

const MapScreen = () => {
  const route = useRoute<RouteProp<HomeStackParamList, "Map">>();
  const places = (route.params?.places ?? []) as Place[];
  const mapRef = useRef<MapView>(null);
  const destinationCoordinates = route.params?.destinationCoordinates;
  const destination = useMemo(() => {
    if (
      !destinationCoordinates ||
      !Number.isFinite(destinationCoordinates.lat) ||
      !Number.isFinite(destinationCoordinates.lng)
    ) {
      return undefined;
    }

    return {
      latitude: destinationCoordinates.lat,
      longitude: destinationCoordinates.lng,
    };
  }, [destinationCoordinates]);
  const placesWithCoordinates = useMemo(
    () =>
      places
        .map((place) => ({ place, coordinates: getCoordinates(place) }))
        .filter(
          (
            item,
          ): item is {
            place: Place;
            coordinates: { latitude: number; longitude: number };
          } => item.coordinates !== undefined,
        ),
    [places],
  );
  const coordinatesToShow = useMemo(
    () => [
      ...(destination ? [destination] : []),
      ...placesWithCoordinates.map((item) => item.coordinates),
    ],
    [destination, placesWithCoordinates],
  );

  useEffect(() => {
    if (coordinatesToShow.length > 1 && mapRef.current) {
      mapRef.current.fitToCoordinates(coordinatesToShow, {
        edgePadding: {
          top: 150,
          right: 150,
          bottom: 150,
          left: 150,
        },
        animated: true,
      });
    }
  }, [coordinatesToShow]);

  const initialCoordinates = destination ?? placesWithCoordinates[0]?.coordinates;
  const hasInitialCoordinates = initialCoordinates !== undefined;
>>>>>>> 0e09b79 (feat: enhance ProfileScreen with trip deletion functionality and improve error handling)
  return (
    <View className="flex-1">
      <MapView
        ref={mapRef}
        style={{ flex: 1, height: "100%" }}
<<<<<<< HEAD
        initialRegion={
          places[0]
            ? { ...places[0].coords, latitudeDelta: 0.5, longitudeDelta: 0.5 }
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
      </MapView>

      {places.length === 0 ? (
        <View style={[overlayStyle, { paddingHorizontal: 16 }]}>
          <View className="bg-white rounded-2xl p-4 shadow-lg">
            <Text className="text-sm text-gray-600 text-center">
              None of your places have a valid location yet. Try adding them
              again.
            </Text>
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
=======
        initialRegion={{
          latitude: initialCoordinates?.latitude ?? 7.9465,
          longitude: initialCoordinates?.longitude ?? -1.0232,
          latitudeDelta: hasInitialCoordinates ? 0.15 : 7,
          longitudeDelta: hasInitialCoordinates ? 0.15 : 5,
        }}
      >
        {placesWithCoordinates.map(({ place, coordinates }, index) => (
          <Marker key={place.id ?? index} coordinate={coordinates}>
            <View
              style={{
                backgroundColor: index === 0 ? "#007AFF" : "#FF3B30",
                padding: index === 0 ? 10 : 6,
                borderRadius: 20,
                borderWidth: 2,
                borderColor: "#fff",
              }}
            />
          </Marker>
        ))}
        {destination && (
          <Marker
            coordinate={destination}
            title={route.params?.destinationName ?? "Trip destination"}
          >
            <View
              style={{
                backgroundColor: "#007AFF",
                padding: 10,
                borderRadius: 20,
                borderWidth: 2,
                borderColor: "#fff",
              }}
            />
          </Marker>
        )}
      </MapView>
>>>>>>> 0e09b79 (feat: enhance ProfileScreen with trip deletion functionality and improve error handling)
    </View>
  );
};

export default MapScreen;
