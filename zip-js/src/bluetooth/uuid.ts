// `BluetoothUUID` and the UUID canonicalization rules of the Web Bluetooth
// specification. The registry names follow the Bluetooth assigned numbers that
// the specification lists; a name outside the three tables throws `TypeError`.
import { defineMethod, installInterface, setName } from './helpers';

const BASE_SUFFIX = '-0000-1000-8000-00805f9b34fb';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const SERVICES: Record<string, number> = {
  generic_access: 0x1800,
  generic_attribute: 0x1801,
  immediate_alert: 0x1802,
  link_loss: 0x1803,
  tx_power: 0x1804,
  current_time: 0x1805,
  reference_time_update: 0x1806,
  next_dst_change: 0x1807,
  glucose: 0x1808,
  health_thermometer: 0x1809,
  device_information: 0x180a,
  heart_rate: 0x180d,
  phone_alert_status: 0x180e,
  battery_service: 0x180f,
  blood_pressure: 0x1810,
  alert_notification: 0x1811,
  human_interface_device: 0x1812,
  scan_parameters: 0x1813,
  running_speed_and_cadence: 0x1814,
  automation_io: 0x1815,
  cycling_speed_and_cadence: 0x1816,
  cycling_power: 0x1818,
  location_and_navigation: 0x1819,
  environmental_sensing: 0x181a,
  body_composition: 0x181b,
  user_data: 0x181c,
  weight_scale: 0x181d,
  bond_management: 0x181e,
  continuous_glucose_monitoring: 0x181f,
  internet_protocol_support: 0x1820,
  indoor_positioning: 0x1821,
  pulse_oximeter: 0x1822,
  http_proxy: 0x1823,
  transport_discovery: 0x1824,
  object_transfer: 0x1825,
  fitness_machine: 0x1826,
  insulin_delivery: 0x183a,
  binary_sensor: 0x183b,
  emergency_configuration: 0x183c,
  authorization_control: 0x183d,
  physical_activity_monitor: 0x183e,
  elapsed_time: 0x183f,
  generic_health_sensor: 0x1840,
  audio_input_control: 0x1843,
  volume_control: 0x1844,
  volume_offset_control: 0x1845,
  coordinated_set_identification: 0x1846,
  media_control: 0x1848,
  generic_media_control: 0x1849,
  constant_tone_extension: 0x184a,
  telephone_bearer: 0x184b,
  generic_telephone_bearer: 0x184c,
  microphone_control: 0x184d,
  audio_output_control: 0x184e,
};

const CHARACTERISTICS: Record<string, number> = {
  'gap.device_name': 0x2a00,
  'gap.appearance': 0x2a01,
  'gap.peripheral_privacy_flag': 0x2a02,
  'gap.reconnection_address': 0x2a03,
  'gap.peripheral_preferred_connection_parameters': 0x2a04,
  'gatt.service_changed': 0x2a05,
  alert_level: 0x2a06,
  tx_power_level: 0x2a07,
  date_time: 0x2a08,
  day_of_week: 0x2a09,
  day_date_time: 0x2a0a,
  exact_time_256: 0x2a0c,
  dst_offset: 0x2a0d,
  time_zone: 0x2a0e,
  local_time_information: 0x2a0f,
  time_with_dst: 0x2a11,
  time_accuracy: 0x2a12,
  time_source: 0x2a13,
  reference_time_information: 0x2a14,
  time_update_control_point: 0x2a16,
  time_update_state: 0x2a17,
  glucose_measurement: 0x2a18,
  battery_level: 0x2a19,
  temperature_measurement: 0x2a1c,
  temperature_type: 0x2a1d,
  intermediate_temperature: 0x2a1e,
  temperature_celsius: 0x2a1f,
  temperature_fahrenheit: 0x2a20,
  measurement_interval: 0x2a21,
  system_id: 0x2a23,
  model_number_string: 0x2a24,
  serial_number_string: 0x2a25,
  firmware_revision_string: 0x2a26,
  hardware_revision_string: 0x2a27,
  software_revision_string: 0x2a28,
  manufacturer_name_string: 0x2a29,
  ieee_11073_20601_regulatory_certification_data_list: 0x2a2a,
  current_time: 0x2a2b,
  magnetic_declination: 0x2a2c,
  scan_refresh: 0x2a31,
  boot_keyboard_input_report: 0x2a32,
  boot_keyboard_output_report: 0x2a33,
  boot_mouse_input_report: 0x2a34,
  blood_pressure_measurement: 0x2a35,
  intermediate_cuff_pressure: 0x2a36,
  heart_rate_measurement: 0x2a37,
  body_sensor_location: 0x2a38,
  heart_rate_control_point: 0x2a39,
  removed_field: 0x2a3a,
  sport: 0x2a3b,
  cycling_power_measurement: 0x2a63,
  cycling_power_vector: 0x2a64,
  cycling_power_control_point: 0x2a66,
  cycling_power_feature: 0x2a65,
  sensor_location: 0x2a5d,
  aerobic_heart_rate_lower_limit: 0x2a7e,
  aerobic_threshold: 0x2a7f,
  age: 0x2a80,
  anaerobic_heart_rate_lower_limit: 0x2a81,
  anaerobic_heart_rate_threshold: 0x2a82,
  anaerobic_heart_rate_upper_limit: 0x2a83,
  aerobic_heart_rate_upper_limit: 0x2a84,
  date_of_birth: 0x2a85,
  date_of_threshold_assessment: 0x2a86,
  email_address: 0x2a87,
  fat_burn_heart_rate_lower_limit: 0x2a88,
  fat_burn_heart_rate_upper_limit: 0x2a89,
  first_name: 0x2a8a,
  five_zone_heart_rate_limits: 0x2a8b,
  gender: 0x2a8c,
  heart_rate_max: 0x2a8d,
  height: 0x2a8e,
  hip_circumference: 0x2a8f,
  last_name: 0x2a90,
  maximum_recommended_heart_rate: 0x2a91,
  resting_heart_rate: 0x2a92,
  sport_type_for_aerobic_and_anaerobic_thresholds: 0x2a93,
  three_zone_heart_rate_limits: 0x2a94,
  two_zone_heart_rate_limit: 0x2a95,
  waist_circumference: 0x2a96,
  weight: 0x2a97,
  weight_measurement: 0x2a98,
  weight_scale_feature: 0x2a9f,
  body_composition_feature: 0x2a9b,
  body_composition_measurement: 0x2a9c,
  altitude: 0x2ab3,
  intermediate_temperature_celsius: 0x2a1f,
  user_control_point: 0x2a9f,
  location_and_speed: 0x2a67,
  navigation: 0x2a68,
  position_quality: 0x2a69,
  longitude: 0x2a6a,
  latitude: 0x2a6b,
  local_north_coordinate: 0x2a6c,
  local_east_coordinate: 0x2a6d,
  gnss_satellite_in_view: 0x2a6e,
  elevation: 0x2a6f,
  pressure: 0x2a70,
  heading: 0x2a71,
  humidity: 0x2a6f,
  true_wind_speed: 0x2a72,
  true_wind_direction: 0x2a73,
  apparent_wind_speed: 0x2a74,
  apparent_wind_direction: 0x2a75,
  gust_factor: 0x2a76,
  pollutant_concentration: 0x2a77,
  air_quality: 0x2a78,
  relative_humidity: 0x2a79,
  indoor_positioning_configuration: 0x2aad,
  latitude_longitude: 0x2aae,
  local_east_coordinate_delimited: 0x2ab1,
  local_north_coordinate_delimited: 0x2ab2,
  barometric_pressure_trend: 0x2aa3,
  digital: 0x2a56,
  analog: 0x2a58,
  analog_output: 0x2a59,
  aggregate: 0x2a5a,
  alert_status: 0x2a3f,
  ringer_control_point: 0x2a40,
  ringer_setting: 0x2a41,
  alert_category_id_bit_mask: 0x2a42,
  alert_category_id: 0x2a43,
  alert_notification_control_point: 0x2a44,
  unread_alert_status: 0x2a45,
  new_alert: 0x2a46,
  supported_new_alert_category: 0x2a47,
  supported_unread_alert_category: 0x2a48,
};

const DESCRIPTORS: Record<string, number> = {
  'gatt.characteristic_extended_properties': 0x2900,
  'gatt.characteristic_user_description': 0x2901,
  'gatt.client_characteristic_configuration': 0x2902,
  'gatt.server_characteristic_configuration': 0x2903,
  'gatt.characteristic_presentation_format': 0x2904,
  'gatt.characteristic_aggregate_format': 0x2905,
  'gatt.valid_range': 0x2906,
  'gatt.external_report_reference': 0x2907,
  'gatt.report_reference': 0x2908,
  'gatt.number_of_digitals': 0x2909,
  'gatt.value_trigger_setting': 0x290a,
  'gatt.environmental_sensing_configuration': 0x290b,
  'gatt.environmental_sensing_measurement': 0x290c,
  'gatt.environmental_sensing_trigger_setting': 0x290d,
};

function canonicalUUID(alias: unknown): string {
  var number = Number(alias);
  if (!Number.isFinite(number)) {
    throw new TypeError(
      "Failed to execute 'canonicalUUID' on 'BluetoothUUID': The provided value is not a valid unsigned long.",
    );
  }
  // [EnforceRange] unsigned long: truncate toward zero, and reject out-of-range.
  var truncated = number < 0 ? Math.ceil(number) : Math.floor(number);
  if (truncated < 0 || truncated > 4294967295) {
    throw new TypeError(
      "Failed to execute 'canonicalUUID' on 'BluetoothUUID': The provided value is outside the range of an unsigned long.",
    );
  }
  var hex = truncated.toString(16);
  while (hex.length < 8) hex = '0' + hex;
  return hex + BASE_SUFFIX;
}

// Converts a `(DOMString or unsigned long)` union argument: a number takes
// the unsigned long branch with ToUint32, every other non-string value takes
// the DOMString branch.
function toUint32(name: unknown): number {
  var number = Number(name);
  if (!Number.isFinite(number) || number === 0) return 0;
  var integer = number < 0 ? Math.ceil(number) : Math.floor(number);
  var modulo = integer % 4294967296;
  return modulo < 0 ? modulo + 4294967296 : modulo;
}

function uuidFromName(name: unknown, table: Record<string, number>, operation: string): string {
  if (typeof name === 'string') {
    if (UUID_PATTERN.test(name)) return name;
    if (Object.prototype.hasOwnProperty.call(table, name)) {
      return canonicalUUID(table[name]);
    }
    throw new TypeError(
      "Failed to execute '" +
        operation +
        "' on 'BluetoothUUID': The provided value '" +
        name +
        "' is not a valid UUID.",
    );
  }
  if (typeof name === 'number') {
    return canonicalUUID(toUint32(name));
  }
  // Every remaining value is converted to DOMString, which is never a valid
  // UUID or registry name.
  var text = String(name);
  throw new TypeError(
    "Failed to execute '" +
      operation +
      "' on 'BluetoothUUID': The provided value '" +
      text +
      "' is not a valid UUID.",
  );
}

export function installUUID(): void {
  if ((globalThis as unknown as Record<string, unknown>)['BluetoothUUID'] !== undefined) {
    return;
  }
  function BluetoothUUID(this: object) {
    void this;
    throw new TypeError('Illegal constructor');
  }
  var proto = installInterface('BluetoothUUID', BluetoothUUID, null);

  function getService(this: unknown, name: unknown): string {
    void this;
    return uuidFromName(name, SERVICES, 'getService');
  }
  function getCharacteristic(this: unknown, name: unknown): string {
    void this;
    return uuidFromName(name, CHARACTERISTICS, 'getCharacteristic');
  }
  function getDescriptor(this: unknown, name: unknown): string {
    void this;
    return uuidFromName(name, DESCRIPTORS, 'getDescriptor');
  }
  function canonical(this: unknown, alias: unknown): string {
    void this;
    return canonicalUUID(alias);
  }

  defineMethod(BluetoothUUID, 'getService', getService, 1);
  defineMethod(BluetoothUUID, 'getCharacteristic', getCharacteristic, 1);
  defineMethod(BluetoothUUID, 'getDescriptor', getDescriptor, 1);
  defineMethod(BluetoothUUID, 'canonicalUUID', canonical, 1);
  setName(BluetoothUUID, 'BluetoothUUID', 0);
  void proto;
}
