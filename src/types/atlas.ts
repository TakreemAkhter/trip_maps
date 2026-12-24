export type WeatherStatus = 'peak' | 'shoulder' | 'off';
export type CrowdLevel = 'quiet' | 'moderate' | 'packed';
export type StartType = 'major_hub' | 'gateway_city' | 'on_site';
export type TripScope = 'single_spot' | 'multi_spot_circuit';
export type TransitMode = 'bus' | 'train' | 'flight' | 'flight+ferry' | 'bus/train';
export type StyleSprite = 'hiker' | 'suv' | 'trekker' | 'beach' | 'island' | 'camp';
export type BiomeTheme = 'alpine' | 'desert' | 'coast' | 'forest' | 'island' | 'plains';
export type AdvisoryCategory = 'flood' | 'landslide' | 'storm' | 'earthquake' | 'protest' | 'roadblock';
export type AdvisorySeverity = 'watch' | 'advisory' | 'warning';

export interface ZoomBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Region {
  region_id: string;
  name: string;
  biome_theme: BiomeTheme;
  zoom_bounds: ZoomBounds;
  center_x: number;
  center_y: number;
  cluster_min_zoom: number;
}

export interface DepartureHub {
  hub_id: string;
  name: string;
  code: string;
  map_x: number;
  map_y: number;
  flag_accent: string;
}

export interface Operator {
  operator_id: string;
  name: string;
  short_badge: string;
  website: string;
  scope: 'pan_india' | 'regional' | 'regional_plus';
  start_model: 'major_hub' | 'gateway_city' | 'mixed';
  brand_accent: string;
  typical_group_size: string;
  trust_notes: string;
  rating_summary: string | null;
}

export interface AtlasMeta {
  version: string;
  data_mode: 'mock' | 'live';
  generated_at: string;
  disclaimer: string;
  regions: Region[];
  hubs: DepartureHub[];
  operators: Operator[];
}

export interface SeasonEntry {
  weather_status: WeatherStatus;
  crowd_level: CrowdLevel;
  note: string;
}

export interface ReachabilityEntry {
  approx_hours: string;
  mode: TransitMode;
  cost_min: number;
  cost_max: number;
  gateway_city: string | null;
  note?: string;
}

export interface FoodInfo {
  is_famous: boolean;
  style: string | null;
  signature_dishes: string[];
}

export interface Destination {
  destination_id: string;
  name: string;
  state: string;
  region_id: string;
  biome_theme: BiomeTheme;
  map_x: number;
  map_y: number;
  vibes: string[];
  ideal_days_min: number;
  ideal_days_max: number;
  summary: string;
  permits_note: string | null;
  food: FoodInfo;
  postcard_asset: string | null;
  seasons: Record<string, SeasonEntry>;
  reachability: Record<string, ReachabilityEntry>;
}

export interface TripStop {
  destination_id: string;
  stop_order: number;
  nights_at_stop: number;
}

export interface ItineraryDay {
  day: number;
  title: string;
  summary: string;
}

export interface NextBatch {
  date: string;
  status: 'open' | 'filling_fast' | 'waitlist';
  price_override: number | null;
}

export interface ReviewSignal {
  rating: number | null;
  sample_size: number | null;
  pros: string[];
  cons: string[];
  summary: string;
}

export interface Trip {
  trip_id: string;
  trip_key: string;
  operator_id: string;
  source_url: string;
  title: string;
  days: number;
  nights: number;
  trip_scope: TripScope;
  edition_label?: string;
  stops: TripStop[];
  start_type: StartType;
  start_location_id: string;
  start_location_name: string;
  pickup_note?: string;
  headline_price: number;
  sharing_tier: string;
  gst_included: boolean | null;
  est_total_price: number;
  price_changed_delta: number | null;
  group_size_min: number | null;
  group_size_max: number | null;
  meals_summary: string;
  inclusions: string[];
  exclusions: string[];
  transit_summary: string;
  vibes: string[];
  style_sprite: StyleSprite;
  active_months: number[];
  itinerary: ItineraryDay[];
  next_batches: NextBatch[];
  review_signal: ReviewSignal | null;
  scraped_at: string;
}

export interface Advisory {
  advisory_id: string;
  category: AdvisoryCategory;
  severity: AdvisorySeverity;
  title: string;
  summary: string;
  affected_regions: string[];
  affected_destinations: string[];
  source_name: string;
  source_url: string;
  observed_at: string;
  expires_at: string;
  active_months?: number[];
  confidence: 'high' | 'medium' | 'low';
}

export interface AtlasDataset {
  meta: AtlasMeta;
  destinations: Destination[];
  trips: Trip[];
  advisories: Advisory[];
}
