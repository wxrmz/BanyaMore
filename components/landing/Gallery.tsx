'use client';

import { AnimatePresence, motion, useInView, useReducedMotion } from 'framer-motion';
import Image from 'next/image';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowIcon } from '@/components/landing/ArrowIcon';
import { useCloseOnBack } from '@/lib/useCloseOnBack';
import { lightboxFigureTransition } from '@/lib/lightboxMotion';

const categories = [
  { id: 'all', name: 'Все' },
  { id: 'sea', name: 'Море' },
  { id: 'interior', name: 'Интерьер' },
  { id: 'steam', name: 'Парная' },
  { id: 'outside', name: 'Снаружи' },
  { id: 'cafe', name: 'Кафе' },
];

const gallery = [
  { src: '/images/gallery/sea-sunset-swings.jpg', title: 'Золотой закат', categories: ['sea'], height: 'h-[390px]' },
  { src: '/images/small-bath-2026-01.jpg', title: 'Малая баня', categories: ['outside'], height: 'h-[330px]' },
  { src: '/images/cafe-2026-01.jpg', title: 'Кафе с видом на море', categories: ['cafe', 'outside'], height: 'h-[430px]' },
  { src: '/images/big-bath-2-2026-08.jpg', title: 'Комната отдыха с видом', categories: ['interior'], height: 'h-[350px]' },
  { src: '/images/gallery/bath-ice-night-01.jpg', title: 'Ледяная ночь', categories: ['outside'], height: 'h-[410px]' },
  { src: '/images/small-bath-2026-05.jpg', title: 'Комната отдыха', categories: ['interior'], height: 'h-[430px]' },
  { src: '/images/big-bath-1-2026-06.jpg', title: 'Большая гостиная', categories: ['interior'], height: 'h-[300px]' },
  { src: '/images/gallery/sea-winter-sunset.jpg', title: 'Зимний закат', categories: ['sea'], height: 'h-[400px]' },
  { src: '/images/big-bath-1-2026-03.jpg', title: 'Вход в Большую баню', categories: ['outside'], height: 'h-[350px]' },
  { src: '/images/cafe-2026-02.jpg', title: 'Терраса кафе у моря', categories: ['cafe', 'outside'], height: 'h-[340px]' },
  { src: '/images/big-bath-2-2026-01.jpg', title: 'Большая баня 2', categories: ['outside'], height: 'h-[340px]' },
  { src: '/images/small-bath-2026-03.jpg', title: 'Комната отдыха с видом', categories: ['interior'], height: 'h-[310px]' },
  { src: '/images/20210509_200041.jpg', title: 'Морской воздух', categories: ['sea'], height: 'h-[430px]' },
  { src: '/images/big-bath-1-2026-01.jpg', title: 'Большая баня', categories: ['outside'], height: 'h-[350px]' },
  { src: '/images/gallery/sea-swing-ships.jpg', title: 'Качели', categories: ['sea'], height: 'h-[330px]' },
  { src: '/images/big-bath-2-2026-02.jpg', title: 'Интерьер Большой бани 2', categories: ['interior'], height: 'h-[300px]' },
  { src: '/images/gallery/winter-bath-complex.jpg', title: 'Зимние бани', categories: ['outside'], height: 'h-[410px]' },
  { src: '/images/cafe-2026-03.jpg', title: 'Летняя терраса кафе', categories: ['cafe', 'outside'], height: 'h-[350px]' },
  { src: '/images/big-bath-1-2026-15.jpg', title: 'Большая баня у моря', categories: ['outside'], height: 'h-[340px]' },
  { src: '/images/small-bath-2026-07.jpg', title: 'Душевая', categories: ['interior'], height: 'h-[430px]' },
  { src: '/images/big-bath-2-2026-03.jpg', title: 'Раздевалка', categories: ['interior'], height: 'h-[410px]' },
  { src: '/images/gallery/winter-sea-sunset.jpg', title: 'Зимнее солнце', categories: ['sea'], height: 'h-[390px]' },
  { src: '/images/big-bath-2-2026-11.jpg', title: 'Комната на втором этаже', categories: ['interior'], height: 'h-[330px]' },
  { src: '/images/big-bath-2-2026-10.jpg', title: 'Просторная парная', categories: ['steam', 'interior'], height: 'h-[430px]' },
  { src: '/images/gallery/complex-sea-panorama.jpg', title: 'У моря', categories: ['sea'], height: 'h-[380px]' },
  { src: '/images/cafe-2026-04.jpg', title: 'Кафе под открытым небом', categories: ['cafe', 'outside'], height: 'h-[360px]' },
  { src: '/images/big-bath-1-2026-07.jpg', title: 'Зона отдыха у моря', categories: ['interior'], height: 'h-[310px]' },
  { src: '/images/small-bath-2026-02.jpg', title: 'Малая баня у моря', categories: ['outside'], height: 'h-[360px]' },
  { src: '/images/big-bath-2-2026-04.jpg', title: 'Зона отдыха', categories: ['interior'], height: 'h-[430px]' },
  { src: '/images/big-bath-1-2026-05.jpg', title: 'Интерьер с видом на море', categories: ['interior'], height: 'h-[430px]' },
  { src: '/images/20250721_204935.jpg', title: 'Домики на закате', categories: ['outside'], height: 'h-[420px]' },
  { src: '/images/gallery/sea-ice-shore.jpg', title: 'Ледяной берег', categories: ['sea'], height: 'h-[400px]' },
  { src: '/images/big-bath-1-2026-09.jpg', title: 'Просторная гостиная', categories: ['interior'], height: 'h-[340px]' },
  { src: '/images/big-bath-2-2026-06.jpg', title: 'Обеденная зона', categories: ['interior'], height: 'h-[310px]' },
  { src: '/images/small-bath-2026-06.jpg', title: 'Душевая и парная', categories: ['interior', 'steam'], height: 'h-[320px]' },
  { src: '/images/gallery/sea-sunset-swing.jpg', title: 'Закат', categories: ['sea'], height: 'h-[370px]' },
  { src: '/images/big-bath-2-2026-05.jpg', title: 'Раздевалка Большой бани', categories: ['interior'], height: 'h-[420px]' },
  { src: '/images/big-bath-1-2026-02.jpg', title: 'Терраса у моря', categories: ['outside'], height: 'h-[350px]' },
  { src: '/images/20201018182427_IMG_8862.JPG', title: 'Вечерний берег', categories: ['sea'], height: 'h-[300px]' },
  { src: '/images/big-bath-2-2026-13.jpg', title: 'Балкон с видом на море', categories: ['outside'], height: 'h-[340px]' },
  { src: '/images/gallery/bath-ice-night-02.jpg', title: 'Зимняя ночь', categories: ['outside'], height: 'h-[400px]' },
  { src: '/images/big-bath-1-2026-10.jpg', title: 'Раздевалка', categories: ['interior'], height: 'h-[330px]' },
  { src: '/images/cafe-2026-05.jpg', title: 'Столики кафе', categories: ['cafe', 'outside'], height: 'h-[430px]' },
  { src: '/images/big-bath-1-2026-04.jpg', title: 'Деревянный интерьер', categories: ['interior'], height: 'h-[430px]' },
  { src: '/images/small-bath-2026-04.jpg', title: 'Тёплый интерьер', categories: ['interior'], height: 'h-[350px]' },
  { src: '/images/big-bath-2-2026-07.jpg', title: 'Гостиная с лестницей', categories: ['interior'], height: 'h-[350px]' },
  { src: '/images/big-bath-1-2026-11.jpg', title: 'Комната отдыха с видом', categories: ['interior'], height: 'h-[350px]' },
  { src: '/images/gallery/sea-haze-swing.jpg', title: 'Тихий берег', categories: ['sea'], height: 'h-[350px]' },
  { src: '/images/photo-10.jpg', title: 'Большая баня', categories: ['outside'], height: 'h-[420px]' },
  { src: '/images/big-bath-2-2026-12.jpg', title: 'Гостиная второго этажа', categories: ['interior'], height: 'h-[320px]' },
  { src: '/images/big-bath-1-2026-12.jpg', title: 'Душевая', categories: ['interior'], height: 'h-[430px]' },
  { src: '/images/gallery/sunset-roofs.jpg', title: 'Огненное небо', categories: ['sea'], height: 'h-[370px]' },
  { src: '/images/big-bath-1-2026-08.jpg', title: 'Большая комната отдыха', categories: ['interior'], height: 'h-[320px]' },
  { src: '/images/small-bath-2026-09.jpg', title: 'Баня у моря', categories: ['outside'], height: 'h-[350px]' },
  { src: '/images/big-bath-2-2026-09.jpg', title: 'Душевая', categories: ['interior'], height: 'h-[430px]' },
  { src: '/images/big-bath-1-2026-14.jpg', title: 'Парная', categories: ['steam', 'interior'], height: 'h-[390px]' },
  { src: '/images/gallery/sea-bath-view.jpg', title: 'Баня у моря', categories: ['sea'], height: 'h-[350px]' },
  { src: '/images/big-bath-1-2026-13.jpg', title: 'Просторная парная', categories: ['steam', 'interior'], height: 'h-[310px]' },
  { src: '/images/cafe-2026-06.jpg', title: 'Уютная терраса кафе', categories: ['cafe', 'outside'], height: 'h-[430px]' },
  { src: '/images/small-bath-2026-08.jpg', title: 'Парная', categories: ['steam', 'interior'], height: 'h-[430px]' },
  { src: '/images/big-bath-2-2026-14.jpg', title: 'Банный комплекс у моря', categories: ['outside'], height: 'h-[350px]' },
  { src: '/images/gallery/sea-twilight-swing.jpg', title: 'Морские сумерки', categories: ['sea'], height: 'h-[380px]' },
  { src: '/images/gallery/winter-sea-path.jpg', title: 'Зимняя тропа', categories: ['sea'], height: 'h-[410px]' },
];

const imageSlideVariants = {
  enter: (direction: 0 | -1 | 1) => ({
    opacity: 0,
    x: direction === 0 ? 0 : direction * 52,
    scale: 0.985,
  }),
  center: {
    opacity: 1,
    x: 0,
    scale: 1,
  },
  exit: (direction: 0 | -1 | 1) => ({
    opacity: 0,
    x: direction === 0 ? 0 : direction * -52,
    scale: 0.985,
  }),
};

const GROW_MS = 800;
const GROW_EASE = 'cubic-bezier(0.65, 0, 0.35, 1)';
const REVEAL_DELAY = 0.15;
const REVEAL_STAGGER = 0.1;
const REVEAL_EASE = [0.215, 0.61, 0.355, 1] as const;

export default function Gallery() {
  const ref = useRef(null);
  const categoryBarRef = useRef<HTMLDivElement | null>(null);
  const categoryRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const pendingScrollYRef = useRef<number | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const growFromRef = useRef<number | null>(null);
  const [revealFrom, setRevealFrom] = useState<number | null>(null);
  const reducedMotion = useReducedMotion();
  const isInView = useInView(ref, { once: true, margin: '-120px' });
  const [filter, setFilter] = useState('all');
  const [selected, setSelected] = useState<number | null>(null);
  const [slideDirection, setSlideDirection] = useState<0 | -1 | 1>(0);
  const [categoryPill, setCategoryPill] = useState<{ height: number; left: number; top: number; width: number } | null>(null);
  const [visibleCount, setVisibleCount] = useState(9);
  const [columnCount, setColumnCount] = useState(3);
  const pageSize = columnCount === 1 ? 3 : 9;
  const visible = useMemo(
    () => gallery.filter((item) => filter === 'all' || item.categories.includes(filter)),
    [filter]
  );
  const displayed = useMemo(() => visible.slice(0, visibleCount), [visible, visibleCount]);
  const displayedColumns = useMemo(() => {
    const columns = Array.from({ length: columnCount }, () => [] as Array<{ image: (typeof gallery)[number]; index: number }>);

    displayed.forEach((image, index) => {
      columns[index % columnCount].push({ image, index });
    });

    return columns;
  }, [columnCount, displayed]);
  const canShowMore = visibleCount < visible.length;
  const selectedImage = selected === null ? null : visible[selected];

  useEffect(() => {
    if (selected === null || visible.length < 2) {
      return;
    }

    const nearbyImages = [
      visible[selected],
      visible[(selected - 1 + visible.length) % visible.length],
      visible[(selected + 1) % visible.length],
    ];

    nearbyImages.forEach(({ src }) => {
      const image = new window.Image();
      image.decoding = 'async';
      image.src = src;
      void image.decode().catch(() => undefined);
    });
  }, [selected, visible]);

  useCloseOnBack(selected !== null, () => setSelected(null));

  const shift = (direction: -1 | 1) => {
    setSlideDirection(direction);
    setSelected((current) => {
      if (current === null) return current;
      return (current + direction + visible.length) % visible.length;
    });
  };

  useLayoutEffect(() => {
    setVisibleCount(pageSize);
    setRevealFrom(null);
  }, [filter, pageSize]);

  useLayoutEffect(() => {
    const grid = gridRef.current;
    const from = growFromRef.current;
    growFromRef.current = null;
    if (!grid || from === null || reducedMotion) return;

    const to = grid.offsetHeight;
    if (to <= from) return;
    grid.style.overflow = 'hidden';
    const growth = grid.animate([{ height: `${from}px` }, { height: `${to}px` }], {
      duration: GROW_MS,
      easing: GROW_EASE,
    });
    growth.onfinish = growth.oncancel = () => {
      grid.style.overflow = '';
    };
    return () => growth.cancel();
  }, [visibleCount, reducedMotion]);

  useLayoutEffect(() => {
    const updateColumnCount = () => {
      setColumnCount(window.innerWidth >= 1280 ? 3 : window.innerWidth >= 768 ? 2 : 1);
    };

    updateColumnCount();
    window.addEventListener('resize', updateColumnCount);
    return () => window.removeEventListener('resize', updateColumnCount);
  }, []);

  useLayoutEffect(() => {
    if (pendingScrollYRef.current === null) return;

    window.scrollTo({ top: pendingScrollYRef.current, behavior: 'instant' });
    pendingScrollYRef.current = null;
  }, [visibleCount]);

  useLayoutEffect(() => {
    const updatePill = () => {
      const bar = categoryBarRef.current;
      const activeButton = categoryRefs.current[filter];

      if (!bar || !activeButton) {
        return;
      }

      const barRect = bar.getBoundingClientRect();
      const activeRect = activeButton.getBoundingClientRect();

      setCategoryPill({
        height: activeRect.height,
        left: activeRect.left - barRect.left,
        top: activeRect.top - barRect.top,
        width: activeRect.width,
      });
    };

    updatePill();
    window.addEventListener('resize', updatePill);
    return () => window.removeEventListener('resize', updatePill);
  }, [filter]);

  return (
    <>
      <section id="gallery" className="gallery-section layer-card section scroll-mt-20 bg-[#090806]" ref={ref}>
        <div className="container-custom">
          <div className="mb-10 grid gap-7 lg:grid-cols-[1fr_auto] lg:items-end">
            <motion.div
              initial={{ y: 32, opacity: 0 }}
              animate={isInView ? { y: 0, opacity: 1 } : {}}
              transition={{ duration: 0.62 }}
            >
              <div className="eyebrow text-[22px] sm:text-[24px] lg:text-[26px]">Галерея</div>
              <h2 className="section-title mt-5 max-w-4xl">Фотографии без ровной сетки - как живой альбом места</h2>
            </motion.div>

            <motion.div
              initial={{ y: 22, opacity: 0 }}
              animate={isInView ? { y: 0, opacity: 1 } : {}}
              transition={{ duration: 0.5, delay: 0.12 }}
              ref={categoryBarRef}
              className="gallery-category-bar relative mx-auto flex min-h-[60px] w-fit flex-wrap items-center justify-center gap-2 rounded-[20px] border border-[#d6a15f]/20 bg-[#21170f]/70 p-1.5 shadow-[inset_0_1px_0_rgba(214,161,95,0.14),0_18px_55px_rgba(0,0,0,0.26)] backdrop-blur-xl sm:min-h-[64px] lg:mx-0 lg:w-auto lg:justify-start"
            >
              {categoryPill && (
                <motion.span
                  aria-hidden="true"
                  initial={false}
                  animate={{
                    height: categoryPill.height,
                    width: categoryPill.width,
                    x: categoryPill.left,
                    y: categoryPill.top,
                  }}
                  transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                  className="absolute left-0 top-0 z-0 rounded-[14px] border border-[#d6a15f]/55 bg-[#d6a15f] shadow-[0_12px_28px_rgba(214,161,95,0.22)]"
                />
              )}
              {categories.map((item) => (
                <motion.button
                  key={item.id}
                  ref={(node) => {
                    categoryRefs.current[item.id] = node;
                  }}
                  type="button"
                  whileTap={{ scale: 0.98 }}
                  onClick={() => {
                    setFilter(item.id);
                    setSelected(null);
                  }}
                  aria-pressed={filter === item.id}
                  className={`relative z-10 h-12 min-w-[80px] rounded-[14px] px-3 text-[18px] font-extrabold transition-colors sm:h-13 sm:min-w-[92px] sm:px-4 sm:text-[21px] ${
                    filter === item.id ? 'text-[#15110d]' : 'text-[#d8d0c4] hover:text-[#f3d09b]'
                  }`}
                >
                  {item.name}
                </motion.button>
              ))}
            </motion.div>
          </div>

          <AnimatePresence mode="wait">
            <motion.div
              key={filter}
              initial={{ opacity: 0 }}
              animate={isInView ? { opacity: 1 } : { opacity: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.34, ease: 'easeOut' }}
              ref={gridRef}
              className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3"
            >
              {displayedColumns.map((column, columnIndex) => (
                <div key={`${filter}-${columnCount}-${columnIndex}`} className="flex min-w-0 flex-col gap-4">
                  {column.map(({ image, index }) => {
                    const order = revealFrom !== null && !reducedMotion ? index - revealFrom : -1;
                    return (
                      <motion.button
                        key={image.src}
                        type="button"
                        initial={
                          order >= 0
                            ? { y: 90, scale: 0.9, rotate: order % 2 ? 3 : -3, opacity: 0 }
                            : { y: 22, opacity: 0 }
                        }
                        animate={{ y: 0, scale: 1, rotate: 0, opacity: 1 }}
                        transition={
                          order >= 0
                            ? { duration: 0.9, ease: REVEAL_EASE, delay: REVEAL_DELAY + order * REVEAL_STAGGER }
                            : { duration: 0.5, ease: [0.22, 1, 0.36, 1] }
                        }
                        onClick={() => {
                          setSlideDirection(0);
                          setSelected(index);
                        }}
                        className={`group block w-full rounded-2xl bg-[#15110d] text-left shadow-[0_20px_70px_rgba(0,0,0,0.24)] ${image.height}`}
                      >
                        <span className="relative block h-full w-full overflow-hidden rounded-2xl">
                          <Image
                            src={image.src}
                            alt={image.title}
                            fill
                            loading={index < pageSize ? 'lazy' : 'eager'}
                            sizes="(min-width: 1280px) 33vw, (min-width: 768px) 50vw, 100vw"
                            quality={75}
                            className="object-cover transition duration-700 group-hover:scale-105"
                          />
                          <span className="absolute inset-x-0 bottom-0 h-[40%] bg-[linear-gradient(180deg,transparent_0%,rgba(9,8,6,0.32)_42%,rgba(9,8,6,0.9)_100%)]" />
                          <span className="absolute bottom-5 left-5 right-5">
                            <span className="gallery-photo-cta inline-flex h-7 items-center text-[16px] font-extrabold uppercase tracking-[0.15em] sm:text-[18px]">
                              Смотреть фото
                              <span className="relative ml-0.5 inline-block h-5 w-9 shrink-0 overflow-visible">
                                <ArrowIcon className="absolute left-0 top-[calc(50%-2px)] h-10 w-10 -translate-y-1/2" />
                              </span>
                            </span>
                          </span>
                        </span>
                      </motion.button>
                    );
                  })}
                </div>
              ))}
            </motion.div>
          </AnimatePresence>

          <AnimatePresence>
            {canShowMore && (
              <motion.div
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 12 }}
                transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                className="mt-8 flex justify-center sm:mt-10"
              >
                <motion.button
                  type="button"
                  onClick={() => {
                    pendingScrollYRef.current = window.scrollY;
                    growFromRef.current = gridRef.current?.offsetHeight ?? null;
                    setRevealFrom(visibleCount);
                    setVisibleCount((count) => count + pageSize);
                  }}
                  whileHover={{ scale: 1.03, y: -2 }}
                  whileTap={{ scale: 0.96 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                  className="group inline-flex h-14 items-center rounded-2xl border border-[#d6a15f]/55 bg-[#d6a15f] px-7 text-[21px] font-extrabold text-[#15110d] shadow-[0_16px_38px_rgba(214,161,95,0.26)] transition-colors hover:bg-[#e3ac68] sm:h-[72px] sm:px-8 sm:text-[27px]"
                >
                  Показать ещё
                  <span className="relative top-[3px] ml-3 inline-block h-8 w-8 overflow-visible transition-transform duration-300 group-hover:translate-y-0.5 sm:h-9 sm:w-9">
                    <svg
                      width="32"
                      height="32"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M6 9l6 6 6-6" />
                    </svg>
                  </span>
                </motion.button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </section>

      <AnimatePresence>
        {selectedImage && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="gallery-lightbox fixed inset-0 z-[70] flex items-center justify-center bg-black/90 p-4 backdrop-blur-md"
            onClick={() => setSelected(null)}
          >
            <motion.figure
              initial={{ y: 30, scale: 0.96, opacity: 0 }}
              animate={{ y: 0, scale: 1, opacity: 1 }}
              exit={{ y: 30, scale: 0.96, opacity: 0 }}
              transition={lightboxFigureTransition}
              className="gallery-lightbox__figure relative flex max-h-[92vh] w-full max-w-6xl flex-col items-center"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="gallery-lightbox__media relative inline-flex max-h-[82vh] max-w-full items-center justify-center">
                <div className="gallery-lightbox__frame overflow-hidden rounded-2xl">
                  <AnimatePresence initial={false} mode="wait" custom={slideDirection}>
                    <motion.img
                      key={selectedImage.src}
                      src={selectedImage.src}
                      decoding="async"
                      alt={selectedImage.title}
                      custom={slideDirection}
                      variants={imageSlideVariants}
                      initial="enter"
                      animate="center"
                      exit="exit"
                      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                      className="gallery-lightbox__image max-h-[78vh] w-full rounded-2xl object-contain"
                    />
                  </AnimatePresence>
                </div>
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="gallery-lightbox__close absolute right-3 top-3 grid h-12 w-12 place-items-center rounded-lg border border-[#d6a15f]/35 bg-[#21170f]/75 font-bold leading-none text-[#f4eee4] shadow-[0_16px_40px_rgba(0,0,0,0.34)] transition hover:border-[#d6a15f]/80 hover:bg-[#d6a15f] hover:text-[#15110d] sm:-right-16 sm:top-0 sm:h-14 sm:w-14"
                  aria-label="Закрыть галерею"
                >
                  <span className="block translate-y-[-1px] text-[36px] leading-none">×</span>
                </button>
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    shift(-1);
                  }}
                  className="gallery-lightbox__arrow gallery-lightbox__arrow--prev absolute left-3 top-1/2 grid h-14 w-14 -translate-y-1/2 place-items-center rounded-xl border border-[#d6a15f]/35 bg-[#21170f]/75 text-5xl font-bold leading-none text-[#f4eee4] shadow-[0_18px_45px_rgba(0,0,0,0.36)] transition hover:border-[#d6a15f]/80 hover:bg-[#d6a15f] hover:text-[#15110d] sm:-left-20 sm:h-16 sm:w-16"
                  aria-label="Предыдущее фото"
                >
                  <ArrowIcon className="h-[60px] w-[60px] -translate-y-[2px]" direction="left" />
                </button>
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    shift(1);
                  }}
                  className="gallery-lightbox__arrow gallery-lightbox__arrow--next absolute right-3 top-1/2 grid h-14 w-14 -translate-y-1/2 place-items-center rounded-xl border border-[#d6a15f]/35 bg-[#21170f]/75 text-5xl font-bold leading-none text-[#f4eee4] shadow-[0_18px_45px_rgba(0,0,0,0.36)] transition hover:border-[#d6a15f]/80 hover:bg-[#d6a15f] hover:text-[#15110d] sm:-right-20 sm:h-16 sm:w-16"
                  aria-label="Следующее фото"
                >
                  <ArrowIcon className="h-[60px] w-[60px] -translate-y-[2px]" />
                </button>
              </div>
            </motion.figure>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
