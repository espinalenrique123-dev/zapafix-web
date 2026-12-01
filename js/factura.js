// Abre el diálogo de impresión del navegador; desde ahí se puede elegir "Guardar como PDF".
document.querySelectorAll('[data-imprimir]').forEach(function(boton) {
  boton.addEventListener('click', function() {
    window.print();
  });
});
