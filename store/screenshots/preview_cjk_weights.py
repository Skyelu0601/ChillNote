"""Three typography alternatives. Writes design-review previews only."""
from pathlib import Path
import json
from PIL import Image, ImageDraw, ImageFont
import render_layout as layout
from generate import sources, EXPORT_SLIDES

ROOT = Path(__file__).resolve().parent
OUT = ROOT / 'design-review/cjk-font-weight'
OUT.mkdir(parents=True, exist_ok=True)
COPY = json.loads((ROOT / 'copy.json').read_text())
PRODUCTION_FONT, BASE_RUNS = layout.font, layout.draw_runs

def BASE_FONT(language, size, weight='Condensed Black'):
    # Preserve the pre-selection faces in this historical comparison.
    system = Path('/System/Library/Fonts')
    if language.startswith('zh'):
        return ImageFont.truetype(str(system / 'Hiragino Sans GB.ttc'), size, index=2)
    if language == 'ja':
        return ImageFont.truetype(str(system / 'ヒラギノ角ゴシック W7.ttc'), size)
    if language == 'ko':
        return ImageFont.truetype(str(system / 'AppleSDGothicNeo.ttc'), size, index=14)
    return PRODUCTION_FONT(language, size, weight)
FONTS = {'zh-Hans':'SourceHanSansSC-Heavy.otf', 'zh-Hant':'SourceHanSansTC-Heavy.otf',
         'ja':'SourceHanSans-Heavy.otf', 'ko':'SourceHanSansK-Heavy.otf'}

class StrokeDraw:
    def __init__(self, draw): self.draw = draw
    def text(self, xy, text, **kwargs):
        size = kwargs['font'].size
        self.draw.text(xy, text, **kwargs, stroke_width=max(1, round(size * .008)), stroke_fill=kwargs['fill'])
    def textbbox(self, xy, text, **kwargs):
        return self.draw.textbbox(xy, text, **kwargs, stroke_width=max(1, round(kwargs['font'].size * .008)))
    def textlength(self, *args, **kwargs): return self.draw.textlength(*args, **kwargs)

def modest_runs(draw, runs, language, x, top, requested_size, max_width, max_height, report, weight='Condensed Black'):
    return BASE_RUNS(StrokeDraw(draw) if layout.is_cjk(language) and weight != 'Semibold' else draw,
                     runs, language, x, top, requested_size, max_width, max_height, report, weight)

def heavy_font(language, size, weight='Condensed Black'):
    if language in FONTS and weight != 'Semibold':
        return ImageFont.truetype(str(ROOT / 'assets/fonts' / FONTS[language]), size)
    return BASE_FONT(language, size, weight)

inputs = sources('ios', None)
labels = ('Current', 'A: slightly bolder', 'B: Source Han Heavy')
for language in FONTS:
    alternatives = []
    for variant in ('current','a','b'):
        layout.font = heavy_font if variant == 'b' else BASE_FONT
        layout.draw_runs = modest_runs if variant == 'a' else BASE_RUNS
        slides = [layout.render_cover('ios', language, COPY[language])[0]]
        slides.extend(layout.render('ios', language, i, COPY[language], inputs[slide])[0]
                      for i, slide in enumerate(EXPORT_SLIDES[1:]))
        row = Image.new('RGB', (1548,559),'white')
        for i, slide in enumerate(slides): row.paste(slide.resize((258,559),Image.Resampling.LANCZOS),(i*258,0))
        row.save(OUT / f'{language}-{variant}-six-pages.png')
        alternatives.append(slides)
    board = Image.new('RGB', (1140, 1350), '#EDEDEB')
    draw = ImageDraw.Draw(board)
    for column, (label, slides) in enumerate(zip(labels, alternatives)):
        draw.text((column*380+16,12),label,font=BASE_FONT('en',24,'Semibold'),fill='#080909')
        board.paste(slides[0].resize((380,824),Image.Resampling.LANCZOS),(column*380,52))
        # Two header crops show white-on-blue and white-on-black legibility.
        for index, y, normalized_bottom in ((1,900,196),(3,1115,193)):
            crop = slides[index].crop((0,0,1290,round(normalized_bottom*2796/828)))
            crop = crop.resize((380,normalized_bottom),Image.Resampling.LANCZOS)
            board.paste(crop,(column*380,y))
    board.save(OUT / f'{language}-comparison.png')
    print(language, 'comparison ready')
layout.font, layout.draw_runs = PRODUCTION_FONT, BASE_RUNS
