import { Controller, Get, Global, Module } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { DEFAULT_DESIGN, FONTS, TEMPLATES, THEMES } from './catalog.js';
import { PdfRenderer, PlaywrightPdfRenderer } from './pdf/pdf-renderer.js';
import { TemplateRenderer } from './template-renderer.js';

@Public()
@Controller('design')
export class DesignController {
  @Get('catalog')
  catalog() {
    return {
      templates: TEMPLATES,
      themes: THEMES,
      fonts: FONTS.map(({ pkg: _pkg, ...f }) => f),
      defaults: DEFAULT_DESIGN,
    };
  }
}

@Global()
@Module({
  controllers: [DesignController],
  providers: [
    TemplateRenderer,
    { provide: PdfRenderer, useClass: PlaywrightPdfRenderer },
  ],
  exports: [TemplateRenderer, PdfRenderer],
})
export class RenderingModule {}
