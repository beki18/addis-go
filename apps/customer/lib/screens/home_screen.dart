import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart';
import 'package:geolocator/geolocator.dart';
import '../services/api.dart';
import '../services/live_events.dart';
import 'search_screen.dart';
import 'bids_screen.dart';

/// Customer home: live OpenStreetMap of Addis, search box for ANY place
/// (typed or tapped), fare estimate, offer slider → then live bids.
class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});
  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  final MapController _map = MapController();
  Place? _from;
  Place? _to;
  Map<String, dynamic>? _est;
  List<dynamic> _categories = [];
  String _category = '';           // chosen car category key
  Map<String, dynamic>? _catInfo;  // its row, for display
  bool _busy = false;
  double _radiusKm = 5; // geofence: drivers within this radius see the offer
  LatLng _center = const LatLng(9.03, 38.74); // Addis Ababa

  @override
  void initState() {
    super.initState();
    _init();
  }

  Future<void> _init() async {
    /* center the map on the customer's real GPS position if permitted */
    try {
      final pos = await Geolocator.getCurrentPosition();
      setState(() => _center = LatLng(pos.latitude, pos.longitude));
    } catch (_) {}
    _loadSettings();
    _loadCategories();
    _checkActive();
  }

  /* car categories with live per-category pricing */
  Future<void> _loadCategories() async {
    try {
      final r = await Api.get('/categories');
      if (!mounted) return;
      final cats = (r['categories'] as List?) ?? [];
      if (cats.isNotEmpty) setState(() {
        _categories = cats;
        _category = _category.isNotEmpty ? _category : cats.first['key'] as String;
        _catInfo = cats.firstWhere((c) => c['key'] == _category, orElse: () => cats.first) as Map<String, dynamic>;
      });
    } on ApiException catch (_) {}
  }

  /* live geofence radius from the server (admin can tune it) */
  Future<void> _loadSettings() async {
    try {
      final r = await Api.get('/settings');
      if (!mounted) return;
      final km = (r['geofenceKm'] as num?)?.toDouble();
      if (km != null) setState(() => _radiusKm = km);
    } on ApiException catch (_) {}
  }

  Future<void> _checkActive() async {
    try {
      final r = await Api.get('/rides/active');
      if (!mounted) return;
      if (r['request'] != null) {
        Navigator.push(context, MaterialPageRoute(builder: (_) => const BidsScreen()));
      }
    } on ApiException catch (_) {}
  }


  Future<void> _pickFrom() async {
    final p = await Navigator.push<Place>(context,
        MaterialPageRoute(builder: (_) => SearchScreen(title: 'Where from?', near: _center)));
    if (p == null) return;
    setState(() => _from = p);
    _map.move(LatLng(p.lat, p.lng), 13.5);
    if (_to != null) _estimate();
  }

  Future<void> _pickTo() async {
    final p = await Navigator.push<Place>(context,
        MaterialPageRoute(builder: (_) => SearchScreen(title: 'Where to?', near: _center)));
    if (p == null) return;
    setState(() => _to = p);
    if (_from != null) _estimate();
  }

  Future<void> _estimate() async {
    if (_from == null || _to == null) return;
    setState(() => _busy = true);
    try {
      final r = await Api.post('/estimate', {'from': _from!.toJson(), 'to': _to!.toJson()});
      setState(() { _est = r; });
    } on ApiException catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    } finally { if (mounted) setState(() => _busy = false); }
  }

  Future<void> _requestRide() async {
    if (_category.isEmpty) return;
    setState(() => _busy = true);
    bool noDrivers = false;
    try {
      final r = await Api.post('/rides', {
        'from': _from!.toJson(), 'to': _to!.toJson(),
        'category': _category, 'paymentMethod': 'cash',
      });
      noDrivers = r['noDrivers'] == true;
    } on ApiException catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    } finally { if (mounted) setState(() => _busy = false); }
    if (!mounted) return;
    Navigator.push(context, MaterialPageRoute(
        builder: (_) => BidsScreen(noDrivers: noDrivers)));
  }

  /* tap the map to set the pick-up directly */
  Future<void> _mapTapped(TapTapPosition _, LatLng ll) async {
    try {
      final r = await Api.get('/places/reverse?lat=${ll.latitude}&lng=${ll.longitude}');
      setState(() => _from = Place(name: r['name'], address: r['address'] ?? '', lat: ll.latitude, lng: ll.longitude));
      if (_to != null) _estimate();
    } on ApiException catch (_) {
      setState(() => _from = Place(name: 'Dropped pin', lat: ll.latitude, lng: ll.longitude));
    }
  }

  @override
  Widget build(BuildContext context) {
    final est = _est?['km'] as num?;  // route km; fares live in perCategory
    final minutes = _est?['minutes'] as num?;
    final options = (_est?['options'] ?? []) as List;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Addis Go'),
        actions: [
          IconButton(icon: const Icon(Icons.logout), onPressed: () async {
            await Api.saveToken(null); LiveEvents.disconnect();
            if (!mounted) return;
            Navigator.pushNamedAndRemoveUntil(context, '/', (_) => false);
          }),
        ],
      ),
      body: Stack(children: [
        /* the live map */
        FlutterMap(
          mapController: _map,
          options: MapOptions(
            initialCenter: _center,
            initialZoom: 12.5,
            onTap: _mapTapped,
          ),
          children: [
            TileLayer(
              urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
              userAgentPackageName: 'et.addisgo.customer',
            ),
            MarkerLayer(markers: [
              if (_from != null) _marker(LatLng(_from!.lat, _from!.lng), Colors.green, 'A'),
              if (_to != null) _marker(LatLng(_to!.lat, _to!.lng), Colors.red, 'B'),
            ]),
            /* geofence: drivers inside this circle see the offer */
            if (_from != null)
              CircleLayer(circles: [
                CircleMarker(
                  point: LatLng(_from!.lat, _from!.lng),
                  radius: _radiusKm * 1000,
                  color: Colors.teal.withOpacity(0.10),
                  borderColor: Colors.teal.withOpacity(0.55),
                  borderStrokeWidth: 1.5,
                ),
              ]),
            if (options.isNotEmpty)
              PolylineLayer(polylines: [
                for (final o in options)
                  Polyline(
                    points: (o['polyline'] as List).map((p) =>
                        LatLng((p as List)[0] as double, p[1] as double)).toList(),
                    color: o['recommended'] == 1 ? Colors.green : Colors.grey.shade400,
                    strokeWidth: o['recommended'] == 1 ? 6 : 3,
                  ),
              ]),
          ],
        ),
        /* search sheet on top of the map */
        Positioned(bottom: 0, left: 0, right: 0, child: _sheet(est, minutes, options)),
      ]),
    );
  }

  Widget _marker(LatLng p, Color c, String label) => Marker(
    point: p,
    width: 40, height: 40,
    child: CircleAvatar(backgroundColor: c, child: Text(label, style: const TextStyle(color: Colors.white))),
  );

  Widget _sheet(num? km, num? minutes, List options) {
    final perCategory = (_est?['perCategory'] ?? {}) as Map;
    final selected = perCategory[_category] as Map<String, dynamic>?;
    final estimate = (selected?['estimate'] as num?)?.toDouble();
    final bd = selected?['breakdown'] as Map<String, dynamic>?;
    final factors = (bd?['factors'] ?? {}) as Map;
    final List<String> activeFactors = [
      if (factors['peak'] != null) 'peak hours',
      if (factors['night'] != null) 'night',
      if ((factors['congestion'] as num?)?.toDouble() != null &&
          (factors['congestion'] as num).toDouble() > 1.01) 'traffic',
      if ((factors['demand'] as num?)?.toDouble() != null &&
          (factors['demand'] as num).toDouble() > 1.01) 'high demand',
    ];
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: const BoxDecoration(color: Colors.white, borderRadius: BorderRadius.vertical(top: Radius.circular(18))),
      child: SafeArea(top: false, child: Column(mainAxisSize: MainAxisSize.min, children: [
        Row(children: [
          Expanded(child: _chip('From', _from?.name ?? 'Tap map or search', Icons.trip_origin, _pickFrom)),
        ]),
        const SizedBox(height: 8),
        Row(children: [
          Expanded(child: _chip('To', _to?.name ?? 'Search any place', Icons.location_on, _pickTo)),
        ]),
        if (_est != null) ...[
          const SizedBox(height: 12),
          /* category picker — the customer never names a price; they pick a car */
          SizedBox(
            height: 92,
            child: ListView.builder(
              scrollDirection: Axis.horizontal,
              itemCount: _categories.length,
              itemBuilder: (_, i) {
                final c = _categories[i] as Map<String, dynamic>;
                final key = c['key'] as String;
                final catEst = ((perCategory[key] as Map?)?['estimate'] as num?)?.toDouble();
                final on = key == _category;
                return GestureDetector(
                  onTap: () => setState(() { _category = key; _catInfo = c; }),
                  child: Container(
                    width: 104, margin: const EdgeInsets.only(right: 8),
                    decoration: BoxDecoration(
                      color: on ? Colors.teal : Colors.grey.shade100,
                      borderRadius: BorderRadius.circular(14),
                      border: on ? Border.all(color: Colors.teal, width: 2) : null,
                    ),
                    padding: const EdgeInsets.all(8),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.center, mainAxisAlignment: MainAxisAlignment.center, children: [
                      Text('${c['icon']}', style: const TextStyle(fontSize: 22)),
                      const SizedBox(height: 2),
                      Text(c['name'].toString().split(' —').first, maxLines: 1, overflow: TextOverflow.ellipsis,
                          style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: on ? Colors.white : Colors.black87)),
                      Text(catEst != null ? '$catEst ETB' : '…',
                          style: TextStyle(fontSize: 12, color: on ? Colors.white : Colors.grey)),
                    ]),
                  ),
                );
              },
            ),
          ),
          if (_catInfo != null)
            Padding(padding: const EdgeInsets.only(top: 6),
              child: Text('${_catInfo!['description']}',
                  maxLines: 2, overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 11, color: Colors.grey))),
          const SizedBox(height: 8),
          Row(crossAxisAlignment: CrossAxisAlignment.center, children: [
            Text(estimate != null ? '$estimate ETB' : '…',
                style: const TextStyle(fontSize: 30, fontWeight: FontWeight.bold)),
            const Spacer(),
            Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
              Text('$minutes min', style: const TextStyle(color: Colors.grey)),
              if (activeFactors.isNotEmpty)
                Text(activeFactors.join(' · '), style: const TextStyle(fontSize: 11, color: Colors.orange)),
            ]),
          ]),
          if (activeFactors.isNotEmpty)
            Padding(padding: const EdgeInsets.only(bottom: 4),
              child: Text('dynamic pricing applied (${activeFactors.join(', ')})',
                  style: const TextStyle(fontSize: 10, color: Colors.grey)) ),
          FilledButton(
            onPressed: (_busy || _from == null || _to == null || _category.isEmpty) ? null : _requestRide,
            child: _busy ? const LinearProgressIndicator()
                : Text(_category.isEmpty ? 'Pick a car type' : 'Request ${_catInfo?['name']?.toString().split(' —').first ?? ''} · drivers will bid'),
          ),
        ] else if (_busy)
          const LinearProgressIndicator(),
      ])),
    );
  }

  Widget _chip(String label, String value, IconData icon, VoidCallback onTap) {
    return InkWell(onTap: onTap, child: Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: BoxDecoration(color: Colors.grey.shade100, borderRadius: BorderRadius.circular(12)),
      child: Row(children: [
        Icon(icon, color: Colors.teal),
        const SizedBox(width: 8),
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(label, style: const TextStyle(fontSize: 11, color: Colors.grey)),
          Text(value, maxLines: 1, overflow: TextOverflow.ellipsis),
        ])),
        const Icon(Icons.search),
      ]),
    ));
  }
}
