import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import '../services/api.dart';
import 'subscribe_screen.dart';

/// Driver registration wizard: identity (Fayda mandatory) → license →
/// vehicle (plate + photos + walk-around video) → AI check → subscription.
class WizardScreen extends StatefulWidget {
  const WizardScreen({super.key});
  @override
  State<WizardScreen> createState() => _WizardScreenState();
}

class _WizardScreenState extends State<WizardScreen> {
  int _step = 0;
  @override
  void initState() {
    super.initState();
    _loadCategories();
  }

  Future<void> _loadCategories() async {
    try {
      final r = await Api.get('/categories');
      if (mounted) setState(() => _categories = (r['categories'] as List?) ?? []);
    } on ApiException catch (_) {}
  }

  final _name = TextEditingController();
  final _fayda = TextEditingController();
  final _lic = TextEditingController();
  final _plate = TextEditingController();
  final _photos = <String>[];
  List<dynamic> _categories = [];
  String? _category;  // the car category this driver serves
  String? _video;
  String? _licPhoto;
  Map<String, dynamic>? _ai;
  bool _busy = false;
  String? _error;

  Future<String?> _pick(bool camera) async {
    final picker = ImagePicker();
    final f = await picker.pickImage(
        source: camera ? ImageSource.camera : ImageSource.gallery, imageQuality: 70);
    return f?.path; // production: upload to server /uploads, store URL
  }

  Future<void> _pickVideo() async {
    final picker = ImagePicker();
    final f = await picker.pickVideo(source: ImageSource.camera, maxDuration: const Duration(seconds: 30));
    if (f != null) setState(() => _video = f.path);
  }

  Future<void> _next() async {
    setState(() { _busy = true; _error = null; });
    try {
      if (_step == 0) {
        if (_name.text.trim().isEmpty) throw 'Enter your full name';
        if (_fayda.text.replaceAll(RegExp(r'\D'), '').length != 12) {
          throw 'Fayda is mandatory for drivers (12 digits)';
        }
        setState(() => _step = 1);
      } else if (_step == 1) {
        if (_lic.text.trim().isEmpty) throw 'Enter your license number';
        setState(() => _step = 2);
      } else if (_step == 2) {
        if (_plate.text.trim().isEmpty) throw 'Enter your plate number';
        if (_photos.length < 2) throw 'Add at least 2 car photos';
        if (_category == null) throw 'Pick the category your car fits';
        await _apply();
      }
    } catch (e) {
      setState(() => _error = e.toString());
    } finally { if (mounted) setState(() => _busy = false); }
  }

  Future<void> _apply() async {
    final r = await Api.post('/driver/apply', {
      'name': _name.text.trim(),
      'fayda': _fayda.text,
      'licenseNo': _lic.text.trim(),
      'plate': _plate.text.trim().toUpperCase(),
      'category': _category,
      'photos': _photos,
      'video': _video,
    });
    if (r['token'] != null) await Api.saveToken(r['token']); // token now has driver role
    setState(() { _ai = r['ai']; _step = 3; });
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Driver registration')),
      body: Stepper(
        currentStep: _step,
        onStepTapped: (_) {},
        controlsBuilder: (context, details) => Padding(
          padding: const EdgeInsets.only(top: 12),
          child: FilledButton(
            onPressed: _busy ? null : _next,
            child: _busy ? const LinearProgressIndicator()
                : Text(_step == 2 ? 'Run AI check & submit' : 'Continue'),
          ),
        ),
        steps: [
          Step(
            title: const Text('Identity'),
            isActive: _step == 0, state: _step > 0 ? StepState.complete : StepState.indexed,
            content: Column(children: [
              TextField(controller: _name, decoration: const InputDecoration(labelText: 'Full name')),
              const SizedBox(height: 10),
              TextField(controller: _fayda, keyboardType: TextInputType.number, maxLength: 12,
                  decoration: const InputDecoration(labelText: 'Fayda ID (mandatory)', helperText: '12-digit national ID')),
            ]),
          ),
          Step(
            title: const Text('License'),
            isActive: _step == 1, state: _step > 1 ? StepState.complete : StepState.indexed,
            content: Column(children: [
              TextField(controller: _lic, decoration: const InputDecoration(labelText: 'License number')),
              const SizedBox(height: 10),
              OutlinedButton.icon(icon: const Icon(Icons.photo_camera), label: const Text('Photo of license'),
                  onPressed: () async { final p = await _pick(true); if (p != null) setState(() => _licPhoto = p); }),
              if (_licPhoto != null) Text(_licPhoto!.split('/').last,
                  style: const TextStyle(fontSize: 12, color: Colors.grey)),
            ]),
          ),
          Step(
            title: const Text('Vehicle'),
            isActive: _step == 2, state: _step > 2 ? StepState.complete : StepState.indexed,
            content: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Car category — requests you receive are for this category:',
                  style: const TextStyle(fontSize: 12, color: Colors.grey)),
              const SizedBox(height: 6),
              Wrap(spacing: 8, runSpacing: 8, children: [
                for (final c in _categories)
                  ChoiceChip(
                    label: Text('${c['icon']} ${c['name'].toString().split(' —').first}'),
                    selected: _category == c['key'],
                    onSelected: (_) => setState(() => _category = c['key'] as String),
                  ),
              ]),
              const SizedBox(height: 12),
              TextField(controller: _plate,
                  decoration: const InputDecoration(labelText: 'Plate number (e.g. 3 AA 12345)')),
              const SizedBox(height: 10),
              OutlinedButton.icon(icon: const Icon(Icons.photo_camera),
                  label: Text('Add car photo (${_photos.length})'),
                  onPressed: () async { final p = await _pick(true); if (p != null) setState(() => _photos.add(p)); }),
              OutlinedButton.icon(icon: const Icon(Icons.videocam),
                  label: Text(_video != null ? 'Video added ✓' : 'Walk-around video (optional)'),
                  onPressed: _pickVideo),
            ]),
          ),
          Step(
            title: const Text('AI check'),
            isActive: _step == 3, state: StepState.indexed,
            content: _ai == null
                ? const Text('Analyzing…')
                : Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              _aiRow('Detected model', '${_ai!['model']}'),
              _aiRow('Detected color', '${_ai!['color']}'),
              _aiRow('Confidence', '${(double.parse('${_ai!['confidence']}') * 100).round()}%'),
              _aiRow('Plate match', _ai!['plateMatch'] == true ? 'yes' : 'no'),
              const SizedBox(height: 12),
              if (_ai!['status'] == 'pass')
                const Text('AI check passed. Choose your subscription.',
                    style: TextStyle(color: Colors.green))
              else if (_ai!['status'] == 'review')
                const Text('Photos will be manually reviewed by our team.',
                    style: TextStyle(color: Colors.orange))
              else
                const Text('Plate mismatch — retake the photos.',
                    style: TextStyle(color: Colors.red)),
              const SizedBox(height: 12),
              FilledButton(onPressed: () => Navigator.pushReplacement(context,
                  MaterialPageRoute(builder: (_) => const SubscribeScreen())),
                  child: const Text('Choose subscription plan')),
            ]),
          ),
        ],
      ),
      bottomNavigationBar: _error != null
          ? Padding(padding: const EdgeInsets.all(10), child: Text(_error!, style: const TextStyle(color: Colors.red)))
          : null,
    );
  }

  Widget _aiRow(String k, String v) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 3),
    child: Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
      Text(k, style: const TextStyle(color: Colors.grey)),
      Text(v, style: const TextStyle(fontWeight: FontWeight.bold)),
    ]),
  );
}
